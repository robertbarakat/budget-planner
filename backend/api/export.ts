import { createSign } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// Export su Google Sheet. Il frontend (utente loggato) manda le tabelle già calcolate; qui si scrive solo nel foglio
// `Budget Planner <anno>` che esiste già nella cartella condivisa con l'account di servizio. Non si crea nessun file e
// non si tocca altro: lo scope Drive è di sola lettura (serve a trovare il foglio per nome), la scrittura è su Sheets.
// Nessun import da ../src: Vercel compila ogni file in place e un import con estensione .ts non si risolve.

const MAX_BODY_BYTES = 3_000_000
const MAX_ROWS = 20_000
const MAX_COLS = 30
const MAX_CELL_CHARS = 1000
const TITLES = ['Budget annuo', 'Flusso di cassa', 'Movimenti'] as const
type Title = (typeof TITLES)[number]
type Cell = string | number | null
interface SheetInput {
  title: Title
  rows: Cell[][]
}
interface ExportBody {
  year: number
  sheets: SheetInput[]
}

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets'
const TIMEOUT_MS = 20_000

class GoogleError extends Error {
  readonly status: number
  constructor(step: string, status: number) {
    super(step)
    this.status = status
  }
}

function fail(status: number, error: string, extra?: Record<string, string>): Response {
  return Response.json({ error }, { status, headers: extra })
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const onlyKeys = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))
const isTitle = (v: unknown): v is Title => typeof v === 'string' && (TITLES as readonly string[]).includes(v)

function parseCell(v: unknown): Cell | undefined {
  if (v === null) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string') return v.length <= MAX_CELL_CHARS && !v.includes('\u0000') ? v : undefined
  return undefined
}

function parseBody(raw: unknown): ExportBody | null {
  if (!isRecord(raw) || !onlyKeys(raw, ['year', 'sheets'])) return null
  const { year, sheets } = raw
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 2000 || year > 2100) return null
  if (!Array.isArray(sheets) || sheets.length < 1 || sheets.length > TITLES.length) return null
  const out: SheetInput[] = []
  for (const s of sheets) {
    if (!isRecord(s) || !onlyKeys(s, ['title', 'rows']) || !isTitle(s.title) || !Array.isArray(s.rows)) return null
    if (s.rows.length > MAX_ROWS || out.some((o) => o.title === s.title)) return null
    const rows: Cell[][] = []
    for (const r of s.rows) {
      if (!Array.isArray(r) || r.length > MAX_COLS) return null
      const cells: Cell[] = []
      for (const c of r) {
        const cell = parseCell(c)
        if (cell === undefined) return null
        cells.push(cell)
      }
      rows.push(cells)
    }
    out.push({ title: s.title, rows })
  }
  return { year, sheets: out }
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url')

function readServiceAccount(): { email: string; key: string } | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') return null
    return { email: parsed.client_email, key: parsed.private_key }
  } catch {
    return null
  }
}

async function call(step: string, url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new GoogleError(step, response.status)
  return response.json()
}

async function googleToken(account: { email: string; key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({ iss: account.email, scope: SCOPES, aud: GOOGLE_TOKEN_URL, iat: now, exp: now + 3600 }),
  )}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(account.key)
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` })
  const data = await call('autenticazione', GOOGLE_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
  if (!isRecord(data) || typeof data.access_token !== 'string') throw new GoogleError('autenticazione', 502)
  return data.access_token
}

interface FoundFile {
  id: string
  webViewLink: string | null
}

async function findSheets(token: string, folderId: string, name: string): Promise<FoundFile[]> {
  const q = `name = '${name}' and '${folderId}' in parents and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  const url = `https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,webViewLink)', pageSize: '5' })}`
  const data = await call('ricerca del foglio', url, { headers: { authorization: `Bearer ${token}` } })
  if (!isRecord(data) || !Array.isArray(data.files)) throw new GoogleError('ricerca del foglio', 502)
  return data.files.flatMap((f: unknown) =>
    isRecord(f) && typeof f.id === 'string' ? [{ id: f.id, webViewLink: typeof f.webViewLink === 'string' ? f.webViewLink : null }] : [],
  )
}

interface TabInfo {
  sheetId: number
  title: string
  rowCount: number
  columnCount: number
}

async function writeTables(token: string, spreadsheetId: string, sheets: SheetInput[]): Promise<void> {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
  const post = (step: string, path: string, body: unknown) => call(step, `${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })

  const meta = await call('lettura del foglio', `${base}?fields=sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`, { headers })
  const tabs: TabInfo[] = []
  if (isRecord(meta) && Array.isArray(meta.sheets)) {
    for (const s of meta.sheets) {
      const p = isRecord(s) && isRecord(s.properties) ? s.properties : null
      const g = p && isRecord(p.gridProperties) ? p.gridProperties : null
      if (p && g && typeof p.sheetId === 'number' && typeof p.title === 'string' && typeof g.rowCount === 'number' && typeof g.columnCount === 'number') {
        tabs.push({ sheetId: p.sheetId, title: p.title, rowCount: g.rowCount, columnCount: g.columnCount })
      }
    }
  }

  // Schede mancanti da aggiungere e schede troppo piccole da allargare (con la dimensione giusta, altrimenti la scrittura fallisce).
  const requests: unknown[] = []
  for (const sheet of sheets) {
    const rowCount = Math.max(sheet.rows.length, 1)
    const columnCount = Math.max(...sheet.rows.map((r) => r.length), 1)
    const tab = tabs.find((t) => t.title === sheet.title)
    if (!tab) {
      requests.push({ addSheet: { properties: { title: sheet.title, gridProperties: { rowCount, columnCount } } } })
    } else if (tab.rowCount < rowCount || tab.columnCount < columnCount) {
      requests.push({
        updateSheetProperties: {
          properties: { sheetId: tab.sheetId, gridProperties: { rowCount: Math.max(tab.rowCount, rowCount), columnCount: Math.max(tab.columnCount, columnCount) } },
          fields: 'gridProperties.rowCount,gridProperties.columnCount',
        },
      })
    }
  }
  if (requests.length > 0) await post('preparazione delle schede', ':batchUpdate', { requests })

  const quoted = (title: string) => `'${title}'`
  await post('pulizia delle schede', '/values:batchClear', { ranges: sheets.map((s) => quoted(s.title)) })
  await post('scrittura dei dati', '/values:batchUpdate', {
    valueInputOption: 'RAW',
    data: sheets.map((s) => ({ range: `${quoted(s.title)}!A1`, majorDimension: 'ROWS', values: s.rows.map((r) => r.map((c) => c ?? '')) })),
  })
}

export async function POST(request: Request): Promise<Response> {
  const header = request.headers.get('authorization') ?? ''
  const jwt = header.startsWith('Bearer ') ? header.slice(7) : ''
  const supabaseUrl = process.env.SUPABASE_URL?.trim()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!supabaseUrl || !serviceKey) return fail(500, 'Configurazione del server incompleta.')
  if (jwt === '') return fail(401, 'Non autorizzato.')
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: userData, error: userError } = await supabase.auth.getUser(jwt)
  if (userError || !userData.user) return fail(401, 'Non autorizzato.')

  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) return fail(413, 'Richiesta troppo grande.')
  const text = await request.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return fail(413, 'Richiesta troppo grande.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return fail(400, 'JSON non valido.')
  }
  const body = parseBody(raw)
  if (!body) return fail(400, 'Contenuto non valido.')

  const account = readServiceAccount()
  const folderId = process.env.GOOGLE_FOLDER_ID?.trim() ?? ''
  if (!account || !/^[\w-]+$/.test(folderId)) return fail(500, 'Configurazione Google incompleta.')

  const name = `Budget Planner ${body.year}`
  try {
    const token = await googleToken(account)
    const found = await findSheets(token, folderId, name)
    if (found.length === 0) return fail(404, `Nella cartella dell'export manca il foglio «${name}»: crealo e riprova.`)
    if (found.length > 1) return fail(409, `Nella cartella dell'export ci sono più fogli chiamati «${name}»: lasciane uno solo.`)
    const file = found[0]!
    await writeTables(token, file.id, body.sheets)
    return Response.json({ ok: true, name, url: file.webViewLink, sheets: body.sheets.map((s) => ({ title: s.title, rows: s.rows.length })) })
  } catch (e) {
    const detail = e instanceof GoogleError ? `${e.message}, codice ${e.status}` : 'errore di rete'
    console.error('export failed', detail)
    return fail(502, `Google non ha completato l'operazione (${detail}).`)
  }
}

export function GET(): Response {
  return fail(405, 'Metodo non consentito.', { Allow: 'POST' })
}
export const PUT = GET
export const PATCH = GET
export const DELETE = GET
