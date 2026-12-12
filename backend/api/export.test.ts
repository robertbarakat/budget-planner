import { generateKeyPairSync } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getUser = vi.fn()
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { getUser } }) }))

const { DELETE, GET, PATCH, POST, PUT } = await import('./export.ts')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const ACCOUNT = JSON.stringify({ client_email: 'export@progetto.iam.gserviceaccount.com', private_key: privateKey })
const FOLDER = '1QMAWcNA2f4vvEJ1vJURSduNGBvNoQpav'
const auth = { authorization: 'Bearer jwt-utente' }

const good = {
  year: 2026,
  sheets: [
    { title: 'Budget annuo', rows: [['Voce', 'Gen', 'Feb'], ['Affitto', -500, null]] },
    { title: 'Flusso di cassa', rows: [['Mese', 'Saldo'], ['Gen', 1000.5]] },
  ],
}
const post = (body: unknown, headers: Record<string, string> = auth) =>
  POST(new Request('http://x/api/export', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }))

interface Call {
  url: string
  method: string
  body: unknown
  headers: Record<string, string>
}
let calls: Call[]
let driveFiles: unknown[]
let tabs: unknown[]
let failUrl: string | null

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
  process.env.SUPABASE_URL = 'http://supabase.test'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key-segreta'
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = ACCOUNT
  process.env.GOOGLE_FOLDER_ID = FOLDER
  calls = []
  driveFiles = [{ id: 'sheet123', webViewLink: 'https://docs.google.com/spreadsheets/d/sheet123' }]
  tabs = [{ properties: { sheetId: 7, title: 'Budget annuo', gridProperties: { rowCount: 1, columnCount: 1 } } }]
  failUrl = null
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const raw = init?.body
    const body = typeof raw === 'string' ? raw : raw instanceof URLSearchParams ? Object.fromEntries(raw) : undefined
    calls.push({ url, method: init?.method ?? 'GET', body, headers: (init?.headers ?? {}) as Record<string, string> })
    if (failUrl && url.includes(failUrl)) return new Response('{}', { status: 403 })
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'token-google' })
    if (url.startsWith('https://www.googleapis.com/drive/v3/files')) return Response.json({ files: driveFiles })
    if (url.startsWith('https://sheets.googleapis.com') && (init?.method ?? 'GET') === 'GET') return Response.json({ sheets: tabs })
    return Response.json({})
  })
})

const sheetsCalls = () => calls.filter((c) => c.url.startsWith('https://sheets.googleapis.com') && c.method === 'POST')
const parsed = (c: Call | undefined) => JSON.parse(String(c?.body)) as Record<string, unknown>

describe('POST /api/export', () => {
  it('scrive le schede nel foglio dell\'anno: allarga la scheda piccola, aggiunge le mancanti, pulisce e scrive in RAW', async () => {
    const response = await post(good)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, name: 'Budget Planner 2026', url: 'https://docs.google.com/spreadsheets/d/sheet123', sheets: [{ title: 'Budget annuo', rows: 2 }, { title: 'Flusso di cassa', rows: 2 }] })

    expect(getUser).toHaveBeenCalledWith('jwt-utente')
    const token = calls[0]!
    expect(token.body).toMatchObject({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer' })
    const list = new URL(calls[1]!.url).searchParams.get('q') ?? ''
    expect(list).toContain(`name = 'Budget Planner 2026'`)
    expect(list).toContain(`'${FOLDER}' in parents`)
    expect(list).toContain('trashed = false')

    const [prepare, clear, write] = sheetsCalls()
    expect(prepare!.url.endsWith('/spreadsheets/sheet123:batchUpdate')).toBe(true)
    expect(parsed(prepare).requests).toEqual([
      { updateSheetProperties: { properties: { sheetId: 7, gridProperties: { rowCount: 2, columnCount: 3 } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } },
      { addSheet: { properties: { title: 'Flusso di cassa', gridProperties: { rowCount: 2, columnCount: 2 } } } },
    ])
    expect(clear!.url.endsWith('/values:batchClear')).toBe(true)
    expect(parsed(clear)).toEqual({ ranges: ["'Budget annuo'", "'Flusso di cassa'"] })
    expect(write!.url.endsWith('/values:batchUpdate')).toBe(true)
    expect(parsed(write)).toEqual({
      valueInputOption: 'RAW',
      data: [
        { range: "'Budget annuo'!A1", majorDimension: 'ROWS', values: [['Voce', 'Gen', 'Feb'], ['Affitto', -500, '']] },
        { range: "'Flusso di cassa'!A1", majorDimension: 'ROWS', values: [['Mese', 'Saldo'], ['Gen', 1000.5]] },
      ],
    })
    expect(calls.every((c) => !c.url.includes('/files/') || c.method === 'GET')).toBe(true)
  })

  it('non allarga né aggiunge niente se le schede esistono già della misura giusta', async () => {
    tabs = [
      { properties: { sheetId: 1, title: 'Budget annuo', gridProperties: { rowCount: 100, columnCount: 26 } } },
      { properties: { sheetId: 2, title: 'Flusso di cassa', gridProperties: { rowCount: 100, columnCount: 26 } } },
    ]
    expect((await post(good)).status).toBe(200)
    expect(sheetsCalls().map((c) => c.url.split('/').pop())).toEqual(['values:batchClear', 'values:batchUpdate'])
  })

  it('401 senza token o con token non valido, senza chiamare Google', async () => {
    expect((await post(good, {})).status).toBe(401)
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'jwt scaduto' } })
    expect((await post(good)).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it.each([
    ['JSON rotto', '{'],
    ['campo in più', { ...good, extra: 1 }],
    ['anno non valido', { ...good, year: 1999 }],
    ['scheda sconosciuta', { year: 2026, sheets: [{ title: 'Altro', rows: [] }] }],
    ['scheda doppia', { year: 2026, sheets: [good.sheets[0], good.sheets[0]] }],
    ['nessuna scheda', { year: 2026, sheets: [] }],
    ['cella non valida', { year: 2026, sheets: [{ title: 'Movimenti', rows: [[{ a: 1 }]] }] }],
    ['troppe colonne', { year: 2026, sheets: [{ title: 'Movimenti', rows: [Array.from({ length: 31 }, () => 'x')] }] }],
    ['testo troppo lungo', { year: 2026, sheets: [{ title: 'Movimenti', rows: [['x'.repeat(1001)]] }] }],
  ])('400: %s', async (_name, body) => {
    expect((await post(body)).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('413 se il corpo è troppo grande', async () => {
    const big = { year: 2026, sheets: [{ title: 'Movimenti', rows: Array.from({ length: 4000 }, () => Array.from({ length: 30 }, () => 'x'.repeat(40))) }] }
    expect((await post(big)).status).toBe(413)
  })

  it('500 se manca la configurazione, senza stampare valori', async () => {
    delete process.env.GOOGLE_FOLDER_ID
    const r1 = await post(good)
    expect(r1.status).toBe(500)
    process.env.GOOGLE_FOLDER_ID = FOLDER
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{non json'
    const r2 = await post(good)
    expect(r2.status).toBe(500)
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    const r3 = await post(good)
    expect(r3.status).toBe(500)
    for (const r of [r1, r2, r3]) expect(JSON.stringify(await r.json())).not.toMatch(/service-role|private_key|BEGIN/)
  })

  it('404 se il foglio dell\'anno non esiste e 409 se ce n\'è più di uno', async () => {
    driveFiles = []
    const missing = await post(good)
    expect(missing.status).toBe(404)
    expect(((await missing.json()) as { error: string }).error).toContain('Budget Planner 2026')
    driveFiles = [{ id: 'a' }, { id: 'b' }]
    expect((await post(good)).status).toBe(409)
    expect(sheetsCalls()).toHaveLength(0)
  })

  it('502 con il passaggio fallito e senza segreti se Google rifiuta', async () => {
    failUrl = 'oauth2.googleapis.com'
    const auth401 = await post(good)
    expect(auth401.status).toBe(502)
    expect(((await auth401.json()) as { error: string }).error).toContain('autenticazione, codice 403')
    failUrl = 'values:batchUpdate'
    const write = await post(good)
    expect(write.status).toBe(502)
    expect(JSON.stringify(await write.json())).not.toMatch(/token-google|BEGIN/)
  })

  it('405 per gli altri metodi', async () => {
    for (const handler of [GET, PUT, PATCH, DELETE]) {
      const r = handler()
      expect(r.status).toBe(405)
      expect(r.headers.get('allow')).toBe('POST')
    }
  })
})
