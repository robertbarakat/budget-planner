import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const upsert = vi.fn()
const order = vi.fn()
const select = vi.fn(() => ({ order }))
const from = vi.fn(() => ({ upsert, select }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc, from }) }))

const { DELETE, GET, PATCH, POST, PUT } = await import('./ai.ts')

const KEY = 'k'.repeat(40)
const SERVICE_KEY = 'service-role-key-segreta'
const auth = { authorization: `Bearer ${KEY}` }
const get = (qs: string, headers: Record<string, string> = auth) => GET(new Request(`http://x/api/ai${qs}`, { headers }))
const post = (body: unknown, headers: Record<string, string> = auth) =>
  POST(new Request('http://x/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }))
const range = '?from=2026-01-01&to=2026-12-31'
const good = {
  year: 2026,
  summary: 'Riepilogo di prova.',
  total_spent: 12000,
  items: [{ title: 'Riduci ristoranti', detail: 'Spesa alta.', area: 'Food & leisure', kind: 'reducible', annual_saving: 480 }],
}

beforeEach(() => {
  vi.stubEnv('AI_ROUTINE_KEY', KEY)
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY)
  rpc.mockReset().mockResolvedValue({ data: { months: [] }, error: null })
  upsert.mockReset().mockResolvedValue({ error: null })
  order.mockReset().mockResolvedValue({ data: [], error: null })
  select.mockClear()
  from.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('autenticazione', () => {
  it.each([
    ['senza header', {}],
    ['chiave sbagliata', { authorization: `Bearer ${'x'.repeat(40)}` }],
    ['chiave più corta', { authorization: 'Bearer corta' }],
    ['header vuoto', { authorization: 'Bearer ' }],
    ['senza "Bearer"', { authorization: KEY }],
  ])('GET e POST rifiutano: %s', async (_name, headers) => {
    expect((await get(range, headers)).status).toBe(401)
    expect((await post(good, headers)).status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('rifiuta la chiave passata nell\'indirizzo', async () => {
    expect((await get(`${range}&key=${KEY}`, {})).status).toBe(401)
  })

  it('rifiuta tutto se la chiave del server è mancante o corta', async () => {
    for (const value of ['', 'abc']) {
      vi.stubEnv('AI_ROUTINE_KEY', value)
      expect((await get(range, { authorization: `Bearer ${value}` })).status).toBe(401)
    }
  })

  it('con variabili Supabase mancanti risponde 500 senza rivelare nulla', async () => {
    vi.stubEnv('SUPABASE_URL', '')
    const res = await get(range)
    expect(res.status).toBe(500)
    const text = await res.text()
    for (const secret of [KEY, SERVICE_KEY, '127.0.0.1']) expect(text).not.toContain(secret)
  })

  it('PUT, PATCH e DELETE: 405 con Allow', () => {
    for (const handler of [PUT, PATCH, DELETE]) {
      const res = handler()
      expect(res.status).toBe(405)
      expect(res.headers.get('allow')).toBe('GET, POST')
    }
  })
})

describe('GET /api/ai (riepilogo)', () => {
  it('restituisce il JSON di ai_summary con le date richieste', async () => {
    rpc.mockResolvedValue({ data: { months: ['2026-01'] }, error: null })
    const res = await get(range)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ months: ['2026-01'] })
    expect(rpc).toHaveBeenCalledWith('ai_summary', { p_from: '2026-01-01', p_to: '2026-12-31' })
  })

  it.each([
    ['parametri mancanti', ''],
    ['data inesistente', '?from=2026-02-30&to=2026-12-31'],
    ['mese 13', '?from=2026-13-01&to=2026-12-31'],
    ['intervallo rovesciato', '?from=2026-12-01&to=2026-01-01'],
    ['oltre 36 mesi', '?from=2020-01-01&to=2026-12-31'],
    ['iniezione SQL', `?from=${encodeURIComponent("2026-01-01'; drop table public.transactions;--")}&to=2026-12-31`],
  ])('400: %s', async (_name, qs) => {
    expect((await get(qs)).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('accetta esattamente 36 mesi', async () => {
    expect((await get('?from=2024-01-01&to=2026-12-31')).status).toBe(200)
  })

  it('errore del database: 500 senza dettagli', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table secret_table' } })
    const res = await get(range)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })
})

describe('GET /api/ai?saved=1 (analisi salvate)', () => {
  it('restituisce le analisi già salvate, senza toccare ai_summary', async () => {
    order.mockResolvedValue({ data: [{ year: 2025, payload: { summary: 'x' }, updated_at: '2026-12-02T07:00:00Z' }], error: null })
    const res = await get('?saved=1')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ insights: [{ year: 2025, payload: { summary: 'x' }, updated_at: '2026-12-02T07:00:00Z' }] })
    expect(from).toHaveBeenCalledWith('insights')
    expect(select).toHaveBeenCalledWith('year, payload, updated_at')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('senza chiave: 401', async () => {
    expect((await get('?saved=1', {})).status).toBe(401)
    expect(from).not.toHaveBeenCalled()
  })

  it('errore del database: 500 senza dettagli', async () => {
    order.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table secret_table' } })
    const res = await get('?saved=1')
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })
})

describe('POST /api/ai (analisi annuale)', () => {
  it('salva con upsert sull\'anno e solo sulla tabella insights', async () => {
    const res = await post(good)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true, year: 2026 })
    expect(from).toHaveBeenCalledTimes(1)
    expect(from).toHaveBeenCalledWith('insights')
    const [row, options] = upsert.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(row.year).toBe(2026)
    expect(row.payload).toEqual({ summary: good.summary, total_spent: good.total_spent, items: good.items })
    expect(options).toEqual({ onConflict: 'year' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('accetta items vuoto, annual_saving null e kind fixed', async () => {
    expect((await post({ ...good, items: [] })).status).toBe(201)
    expect((await post({ ...good, items: [{ ...good.items[0], annual_saving: null, kind: 'fixed' }] })).status).toBe(201)
  })

  const mutate = (fn: (b: Record<string, any>) => void) => {
    const b = structuredClone(good) as Record<string, any>
    fn(b)
    return b
  }
  const bad: Record<string, Record<string, unknown>> = {
    'anno fuori intervallo': mutate((b) => { b.year = 1999 }),
    'anno decimale': mutate((b) => { b.year = 2026.5 }),
    'anno stringa': mutate((b) => { b.year = '2026' }),
    'anno mancante': mutate((b) => { delete b.year }),
    'summary mancante': mutate((b) => { delete b.summary }),
    'summary vuoto': mutate((b) => { b.summary = '   ' }),
    'summary oltre 1500': mutate((b) => { b.summary = 'a'.repeat(1501) }),
    'total_spent negativo': mutate((b) => { b.total_spent = -1 }),
    'total_spent stringa': mutate((b) => { b.total_spent = '1' }),
    'total_spent mancante': mutate((b) => { delete b.total_spent }),
    'items non array': mutate((b) => { b.items = 'x' }),
    'oltre 20 items': mutate((b) => { b.items = Array(21).fill(good.items[0]) }),
    'campo in più in alto': mutate((b) => { b.extra = 1 }),
    'campo in più nell\'item': mutate((b) => { b.items[0].x = 1 }),
    'title mancante': mutate((b) => { delete b.items[0].title }),
    'title oltre 120': mutate((b) => { b.items[0].title = 'a'.repeat(121) }),
    'detail oltre 600': mutate((b) => { b.items[0].detail = 'a'.repeat(601) }),
    'area vuota': mutate((b) => { b.items[0].area = '' }),
    'kind non valido': mutate((b) => { b.items[0].kind = 'altro' }),
    'kind mancante': mutate((b) => { delete b.items[0].kind }),
    'saving negativo': mutate((b) => { b.items[0].annual_saving = -1 }),
    'saving stringa': mutate((b) => { b.items[0].annual_saving = '480' }),
    'saving enorme': mutate((b) => { b.items[0].annual_saving = 1e9 }),
    'saving mancante': mutate((b) => { delete b.items[0].annual_saving }),
    'item non oggetto': mutate((b) => { b.items = [5] }),
    'carattere nullo nel testo': mutate((b) => { b.summary = 'a\u0000b' }),
  }
  it.each(Object.entries(bad))('400: %s', async (_name, body) => {
    expect((await post(body)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it.each([
    ['JSON rotto', '{"year":'],
    ['corpo vuoto', ''],
    ['array', '[]'],
    ['NaN', '{"year":2026,"summary":"a","total_spent":NaN,"items":[]}'],
  ])('400: %s', async (_name, raw) => {
    expect((await post(raw)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('413 oltre 20 KB, anche con content-length bugiardo', async () => {
    const big = JSON.stringify({ ...good, summary: 'a'.repeat(30_000) })
    expect((await post(big)).status).toBe(413)
    const lying = await POST(new Request('http://x/api/ai', { method: 'POST', headers: { ...auth, 'content-length': '10' }, body: big }))
    expect(lying.status).toBe(413)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('testo con HTML, SQL ed emoji è salvato così com\'è', async () => {
    const evil = "<script>alert(1)</script> '); drop table public.insights;-- 😀 è"
    expect((await post({ ...good, summary: evil })).status).toBe(201)
    const [row] = upsert.mock.calls[0] as [{ payload: { summary: string } }]
    expect(row.payload.summary).toBe(evil)
  })

  it('errore del database: 500 senza dettagli', async () => {
    upsert.mockResolvedValue({ error: { code: '42501', message: 'permission denied for table secret_table' } })
    const res = await post(good)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })

  it('nessuna risposta di errore contiene le chiavi', async () => {
    for (const res of [await post('{'), await post(good, {}), await get('?from=x&to=y')]) {
      const text = await res.text()
      expect(text).not.toContain(KEY)
      expect(text).not.toContain(SERVICE_KEY)
    }
  })
})
