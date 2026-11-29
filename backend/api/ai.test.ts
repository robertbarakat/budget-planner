import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const upsert = vi.fn()
const limit = vi.fn()
const order = vi.fn(() => ({ limit }))
const insightsSelect = vi.fn(() => ({ order }))
const inIds = vi.fn()
const itemsSelect = vi.fn(() => ({ in: inIds }))
const from = vi.fn((table: string) => (table === 'insights' ? { upsert, select: insightsSelect } : { select: itemsSelect }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc, from }) }))

const { DELETE, GET, PATCH, POST, PUT } = await import('./ai.ts')

const KEY = 'k'.repeat(40)
const SERVICE_KEY = 'service-role-key-segreta'
const auth = { authorization: `Bearer ${KEY}` }
const get = (qs = '', headers: Record<string, string> = auth) => GET(new Request(`http://x/api/ai${qs}`, { headers }))
const post = (body: unknown, headers: Record<string, string> = auth) =>
  POST(new Request('http://x/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }))
const good = {
  month: '2026-10',
  summary: 'Riepilogo di prova.',
  items: [{ budget_item_id: 7, title: 'Mutuo', detail: 'Rata fissa fino al 2031: non aggiungere altre rate.', nature: 'blocked', amount_ytd: 3000, annual_saving: null }],
  income_ideas: [{ title: 'Spunto', detail: 'Idea generale sulle entrate.' }],
  tax_flags: [{ title: 'Acconto', detail: 'Da confermare col commercialista.' }],
  memory: { summary: 'Ottobre analizzato.', follow_ups: ['Controllare la rata a novembre'], watch: [{ budget_item_id: 7, note: 'Rate residue' }] },
}

beforeEach(() => {
  vi.stubEnv('AI_ROUTINE_KEY', KEY)
  vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY)
  rpc.mockReset().mockResolvedValue({ data: { last_closed_month: '2026-10', year: 2026 }, error: null })
  upsert.mockReset().mockResolvedValue({ error: null })
  limit.mockReset().mockResolvedValue({ data: [], error: null })
  order.mockClear()
  insightsSelect.mockClear()
  inIds.mockReset().mockResolvedValue({ data: [{ id: 7 }], error: null })
  itemsSelect.mockClear()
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
    expect((await get('', headers)).status).toBe(401)
    expect((await post(good, headers)).status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
    expect(from).not.toHaveBeenCalled()
  })

  it('rifiuta la chiave passata nell\'indirizzo', async () => {
    expect((await get(`?key=${KEY}`, {})).status).toBe(401)
  })

  it('rifiuta tutto se la chiave del server è mancante o corta', async () => {
    for (const value of ['', 'abc']) {
      vi.stubEnv('AI_ROUTINE_KEY', value)
      expect((await get('', { authorization: `Bearer ${value}` })).status).toBe(401)
    }
  })

  it('con variabili Supabase mancanti risponde 500 senza rivelare nulla', async () => {
    vi.stubEnv('SUPABASE_URL', '')
    const res = await get()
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

describe('GET /api/ai (contesto)', () => {
  it('restituisce ai_context con la data di oggi e la memoria precedente', async () => {
    rpc.mockResolvedValue({ data: { last_closed_month: '2026-10' }, error: null })
    limit.mockResolvedValue({ data: [{ month: '2026-09-01', memory: { summary: 'x' } }], error: null })
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ context: { last_closed_month: '2026-10' }, previous: { month: '2026-09-01', memory: { summary: 'x' } } })
    expect(rpc).toHaveBeenCalledWith('ai_context', { p_today: new Date().toISOString().slice(0, 10) })
    expect(insightsSelect).toHaveBeenCalledWith('month, memory')
  })

  it('senza analisi precedenti: previous è null', async () => {
    expect(await (await get('?view=context')).json()).toMatchObject({ previous: null })
  })

  it('errore di ai_context: 500 senza dettagli', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table secret_table' } })
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })

  it('errore sulla memoria: 500', async () => {
    limit.mockResolvedValue({ data: null, error: { code: '42501', message: 'secret_table' } })
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })

  it('vista sconosciuta: 400', async () => {
    expect((await get('?view=altro')).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('GET /api/ai?view=latest e ?view=history', () => {
  it('latest: l\'ultima analisi, senza toccare ai_context', async () => {
    limit.mockResolvedValue({ data: [{ month: '2026-10-01', payload: { summary: 'x' }, memory: {}, updated_at: 't' }], error: null })
    const res = await get('?view=latest')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ insight: { month: '2026-10-01', payload: { summary: 'x' }, memory: {}, updated_at: 't' } })
    expect(insightsSelect).toHaveBeenCalledWith('month, payload, memory, updated_at')
    expect(order).toHaveBeenCalledWith('month', { ascending: false })
    expect(limit).toHaveBeenCalledWith(1)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('latest senza analisi: insight null', async () => {
    expect(await (await get('?view=latest')).json()).toEqual({ insight: null })
  })

  it('history: elenco dal più recente, al massimo 24', async () => {
    limit.mockResolvedValue({ data: [{ month: '2026-10-01' }, { month: '2026-09-01' }], error: null })
    const res = await get('?view=history')
    expect(await res.json()).toEqual({ insights: [{ month: '2026-10-01' }, { month: '2026-09-01' }] })
    expect(limit).toHaveBeenCalledWith(24)
  })

  it('errore del database: 500 senza dettagli', async () => {
    limit.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied for table secret_table' } })
    const res = await get('?view=history')
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret_table')
  })

  it('senza chiave: 401', async () => {
    expect((await get('?view=latest', {})).status).toBe(401)
    expect(from).not.toHaveBeenCalled()
  })
})

describe('POST /api/ai (analisi mensile)', () => {
  it('salva con upsert sul mese; analisi e memoria in colonne separate', async () => {
    const res = await post(good)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true, month: '2026-10' })
    const [row, options] = upsert.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>]
    expect(row.month).toBe('2026-10-01')
    expect(row.payload).toEqual({ summary: good.summary, items: good.items, income_ideas: good.income_ideas, tax_flags: good.tax_flags })
    expect(row.memory).toEqual(good.memory)
    expect(options).toEqual({ onConflict: 'month' })
    expect(from).toHaveBeenCalledWith('insights')
    expect(from).toHaveBeenCalledWith('budget_items')
    expect(inIds).toHaveBeenCalledWith('id', [7])
  })

  it('accetta liste vuote, saving null e tutte le nature', async () => {
    const empty = { ...good, items: [], income_ideas: [], tax_flags: [], memory: { summary: 'x', follow_ups: [], watch: [] } }
    expect((await post(empty)).status).toBe(201)
    expect(inIds).not.toHaveBeenCalled()
    for (const nature of ['blocked', 'contract', 'reducible', 'extraordinary', 'ok']) {
      expect((await post({ ...good, items: [{ ...good.items[0], nature, annual_saving: 120 }] })).status).toBe(201)
    }
  })

  it('accetta il caso più grande e resta sotto il tetto di 128 KB del payload (anche con tutte lettere accentate)', async () => {
    const max = {
      ...good,
      summary: 'a'.repeat(3000),
      items: Array(25).fill({ ...good.items[0], detail: 'è'.repeat(1500) }),
      income_ideas: Array(5).fill({ title: 't'.repeat(120), detail: 'è'.repeat(1500) }),
      tax_flags: Array(5).fill({ title: 't'.repeat(120), detail: 'è'.repeat(1500) }),
      memory: { summary: 'a'.repeat(3000), follow_ups: Array(10).fill('a'.repeat(300)), watch: Array(15).fill({ budget_item_id: 7, note: 'a'.repeat(300) }) },
    }
    const body = JSON.stringify(max)
    expect(new TextEncoder().encode(body).length).toBeLessThan(160_000)
    expect((await post(max)).status).toBe(201)
    const [row] = upsert.mock.calls[0] as [{ payload: unknown }]
    expect(new TextEncoder().encode(JSON.stringify(row.payload)).length).toBeLessThan(131_072)
  })

  it('rifiuta una voce inesistente (nelle analisi o nella memoria) senza salvare', async () => {
    inIds.mockResolvedValue({ data: [], error: null })
    const res = await post(good)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('non esiste')
    inIds.mockResolvedValue({ data: [{ id: 7 }], error: null })
    const watchBad = structuredClone(good)
    watchBad.memory.watch = [{ budget_item_id: 999, note: 'x' }]
    expect((await post(watchBad)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('rifiuta un mese diverso dall\'ultimo mese chiuso', async () => {
    rpc.mockResolvedValue({ data: { last_closed_month: '2026-09' }, error: null })
    expect((await post(good)).status).toBe(400)
    rpc.mockResolvedValue({ data: { last_closed_month: null }, error: null })
    expect((await post(good)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  const mutate = (fn: (b: Record<string, any>) => void) => {
    const b = structuredClone(good) as Record<string, any>
    fn(b)
    return b
  }
  const bad: Record<string, Record<string, unknown>> = {
    'mese mancante': mutate((b) => { delete b.month }),
    'mese 13': mutate((b) => { b.month = '2026-13' }),
    'mese con giorno': mutate((b) => { b.month = '2026-10-01' }),
    'mese numero': mutate((b) => { b.month = 202610 }),
    'anno fuori intervallo': mutate((b) => { b.month = '1999-10' }),
    'summary mancante': mutate((b) => { delete b.summary }),
    'summary vuoto': mutate((b) => { b.summary = '   ' }),
    'summary oltre 3000': mutate((b) => { b.summary = 'a'.repeat(3001) }),
    'items non array': mutate((b) => { b.items = 'x' }),
    'oltre 25 items': mutate((b) => { b.items = Array(26).fill(good.items[0]) }),
    'campo in più in alto': mutate((b) => { b.extra = 1 }),
    'campo in più nell\'item': mutate((b) => { b.items[0].x = 1 }),
    'vecchio campo year': mutate((b) => { b.year = 2026 }),
    'id voce mancante': mutate((b) => { delete b.items[0].budget_item_id }),
    'id voce stringa': mutate((b) => { b.items[0].budget_item_id = '7' }),
    'id voce decimale': mutate((b) => { b.items[0].budget_item_id = 7.5 }),
    'id voce zero': mutate((b) => { b.items[0].budget_item_id = 0 }),
    'title mancante': mutate((b) => { delete b.items[0].title }),
    'title oltre 120': mutate((b) => { b.items[0].title = 'a'.repeat(121) }),
    'detail oltre 1500': mutate((b) => { b.items[0].detail = 'a'.repeat(1501) }),
    'spunto detail oltre 1500': mutate((b) => { b.income_ideas[0].detail = 'a'.repeat(1501) }),
    'memoria summary oltre 3000': mutate((b) => { b.memory.summary = 'a'.repeat(3001) }),
    'nature non valida': mutate((b) => { b.items[0].nature = 'altro' }),
    'nature mancante': mutate((b) => { delete b.items[0].nature }),
    'amount_ytd negativo': mutate((b) => { b.items[0].amount_ytd = -5 }),
    'amount_ytd stringa': mutate((b) => { b.items[0].amount_ytd = '3000' }),
    'amount_ytd mancante': mutate((b) => { delete b.items[0].amount_ytd }),
    'saving negativo': mutate((b) => { b.items[0].annual_saving = -1 }),
    'saving stringa': mutate((b) => { b.items[0].annual_saving = '480' }),
    'saving enorme': mutate((b) => { b.items[0].annual_saving = 1e9 }),
    'saving mancante': mutate((b) => { delete b.items[0].annual_saving }),
    'item non oggetto': mutate((b) => { b.items = [5] }),
    'spunti mancanti': mutate((b) => { delete b.income_ideas }),
    'oltre 5 spunti': mutate((b) => { b.income_ideas = Array(6).fill(good.income_ideas[0]) }),
    'spunto senza detail': mutate((b) => { delete b.income_ideas[0].detail }),
    'segnalazioni fiscali mancanti': mutate((b) => { delete b.tax_flags }),
    'oltre 5 segnalazioni': mutate((b) => { b.tax_flags = Array(6).fill(good.tax_flags[0]) }),
    'memoria mancante': mutate((b) => { delete b.memory }),
    'memoria senza summary': mutate((b) => { delete b.memory.summary }),
    'oltre 10 follow_ups': mutate((b) => { b.memory.follow_ups = Array(11).fill('x') }),
    'follow_up vuoto': mutate((b) => { b.memory.follow_ups = [''] }),
    'follow_up oltre 300': mutate((b) => { b.memory.follow_ups = ['a'.repeat(301)] }),
    'oltre 15 watch': mutate((b) => { b.memory.watch = Array(16).fill(good.memory.watch[0]) }),
    'watch senza nota': mutate((b) => { delete b.memory.watch[0].note }),
    'watch con id stringa': mutate((b) => { b.memory.watch[0].budget_item_id = 'x' }),
    'campo in più nella memoria': mutate((b) => { b.memory.x = 1 }),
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
    ['NaN', '{"month":"2026-10","summary":"a","items":[{"amount_ytd":NaN}]}'],
  ])('400: %s', async (_name, raw) => {
    expect((await post(raw)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('413 oltre 160 KB, anche con content-length bugiardo', async () => {
    const big = JSON.stringify({ ...good, summary: 'a'.repeat(170_000) })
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

  it('errori del database: 500 senza dettagli', async () => {
    upsert.mockResolvedValue({ error: { code: '42501', message: 'permission denied for table secret_table' } })
    const a = await post(good)
    expect(a.status).toBe(500)
    expect(await a.text()).not.toContain('secret_table')
    inIds.mockResolvedValue({ data: null, error: { code: '42501', message: 'secret_table' } })
    const b = await post(good)
    expect(b.status).toBe(500)
    expect(await b.text()).not.toContain('secret_table')
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'secret_table' } })
    const c = await post(good)
    expect(c.status).toBe(500)
    expect(await c.text()).not.toContain('secret_table')
  })

  it('nessuna risposta di errore contiene le chiavi', async () => {
    for (const res of [await post('{'), await post(good, {}), await get('?view=x')]) {
      const text = await res.text()
      expect(text).not.toContain(KEY)
      expect(text).not.toContain(SERVICE_KEY)
    }
  })
})
