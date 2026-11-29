import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const upsert = vi.fn()
const from = vi.fn(() => ({ upsert }))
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
  month: '2026-11-01',
  summary: 'Riepilogo di prova.',
  items: [{ title: 'Riduci ristoranti', detail: 'Spesa sopra la media.', area: 'Food & leisure', monthly_saving: 40 }],
}

beforeEach(() => {
  vi.stubEnv('AI_ROUTINE_KEY', KEY)
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY)
  rpc.mockReset().mockResolvedValue({ data: { months: [] }, error: null })
  upsert.mockReset().mockResolvedValue({ error: null })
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

describe('POST /api/ai (suggerimenti)', () => {
  it('salva con upsert sul mese e solo sulla tabella insights', async () => {
    const res = await post(good)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true, month: '2026-11-01' })
    expect(from).toHaveBeenCalledTimes(1)
    expect(from).toHaveBeenCalledWith('insights')
    const [row, options] = upsert.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(row.month).toBe('2026-11-01')
    expect(row.payload).toEqual({ summary: good.summary, items: good.items })
    expect(options).toEqual({ onConflict: 'month' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('accetta items vuoto e monthly_saving null', async () => {
    expect((await post({ ...good, items: [] })).status).toBe(201)
    expect((await post({ ...good, items: [{ ...good.items[0], monthly_saving: null }] })).status).toBe(201)
  })

  const mutate = (fn: (b: typeof good & Record<string, unknown>) => void) => {
    const b = structuredClone(good) as typeof good & Record<string, unknown>
    fn(b)
    return b
  }
  const bad: Record<string, ReturnType<typeof mutate>> = {
    'mese non primo del mese': mutate((b) => { b.month = '2026-11-15' }),
    'mese senza giorno': mutate((b) => { b.month = '2026-11' }),
    'mese inesistente': mutate((b) => { b.month = '2026-02-30' }),
    'mese numerico': mutate((b) => { b.month = 20261101 as unknown as string }),
    'summary mancante': mutate((b) => { delete (b as Partial<typeof b>).summary }),
    'summary vuoto': mutate((b) => { b.summary = '   ' }),
    'summary oltre 1000': mutate((b) => { b.summary = 'a'.repeat(1001) }),
    'items non array': mutate((b) => { b.items = 'x' as unknown as typeof b.items }),
    'oltre 15 items': mutate((b) => { b.items = Array(16).fill(good.items[0]) as typeof b.items }),
    'campo in più in alto': mutate((b) => { b.extra = 1 }),
    'campo in più nell\'item': mutate((b) => { (b.items[0] as Record<string, unknown>).x = 1 }),
    'title mancante': mutate((b) => { delete (b.items[0] as Partial<(typeof b.items)[0]>).title }),
    'title oltre 120': mutate((b) => { b.items[0]!.title = 'a'.repeat(121) }),
    'detail oltre 600': mutate((b) => { b.items[0]!.detail = 'a'.repeat(601) }),
    'area vuota': mutate((b) => { b.items[0]!.area = '' }),
    'saving negativo': mutate((b) => { b.items[0]!.monthly_saving = -1 }),
    'saving stringa': mutate((b) => { b.items[0]!.monthly_saving = '40' as unknown as number }),
    'saving enorme': mutate((b) => { b.items[0]!.monthly_saving = 1e9 }),
    'saving mancante': mutate((b) => { delete (b.items[0] as Partial<(typeof b.items)[0]>).monthly_saving }),
    'item non oggetto': mutate((b) => { b.items = [5] as unknown as typeof b.items }),
    'carattere nullo nel testo': mutate((b) => { b.summary = 'a\u0000b' }),
  }
  it.each(Object.entries(bad))('400: %s', async (_name, body) => {
    expect((await post(body)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it.each([
    ['JSON rotto', '{"month":'],
    ['corpo vuoto', ''],
    ['array', '[]'],
    ['NaN', '{"month":"2026-11-01","summary":"a","items":[{"title":"a","detail":"b","area":"c","monthly_saving":NaN}]}'],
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

  it('testo con HTML, SQL ed emoji è salvato così com\'è (nessuna interpretazione)', async () => {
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
