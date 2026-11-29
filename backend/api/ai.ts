import { createHash, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// Funzione amministrativa esplicita: usa la chiave di servizio (aggira la RLS) ma è chiamata solo dalla routine mensile IA,
// autenticata con AI_ROUTINE_KEY. Legge `ai_context`, `insights` e (solo gli id) `budget_items`; scrive solo `insights`.

const MAX_BODY_BYTES = 160_000
const MAX_ITEMS = 25
const MAX_SMALL_LISTS = 5
const MAX_FOLLOW_UPS = 10
const MAX_WATCH = 15
const HISTORY_LIMIT = 24
const NATURES = ['blocked', 'contract', 'reducible', 'extraordinary', 'ok'] as const

const sha = (v: string) => createHash('sha256').update(v).digest()

function fail(status: number, error: string, extra?: Record<string, string>): Response {
  return Response.json({ error }, { status, headers: extra })
}

function authorized(request: Request): boolean {
  const expected = process.env.AI_ROUTINE_KEY ?? ''
  const header = request.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (expected.length < 32 || given === '') return false
  return timingSafeEqual(sha(expected), sha(given))
}

// Variabili lette qui (senza importare da src/): Vercel compila ogni file in place e un import con estensione .ts non si risolve.
function db() {
  const url = process.env.SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

const today = () => new Date().toISOString().slice(0, 10)

async function readContext(client: NonNullable<ReturnType<typeof db>>): Promise<Response> {
  const { data, error } = await client.rpc('ai_context', { p_today: today() })
  if (error) {
    console.error('ai_context failed', error.code)
    return fail(500, 'Impossibile leggere il contesto.')
  }
  const prev = await client.from('insights').select('month, memory').order('month', { ascending: false }).limit(1)
  if (prev.error) {
    console.error('insights memory read failed', prev.error.code)
    return fail(500, 'Impossibile leggere la memoria dell\'analisi precedente.')
  }
  return Response.json({ context: data, previous: prev.data?.[0] ?? null })
}

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) return fail(401, 'Non autorizzato.')
  const client = db()
  if (!client) return fail(500, 'Configurazione del server incompleta.')
  const view = new URL(request.url).searchParams.get('view') ?? 'context'
  if (view === 'context') return readContext(client)
  if (view === 'latest' || view === 'history') {
    const query = client.from('insights').select('month, payload, memory, updated_at').order('month', { ascending: false })
    const { data, error } = await query.limit(view === 'latest' ? 1 : HISTORY_LIMIT)
    if (error) {
      console.error('insights read failed', error.code)
      return fail(500, 'Impossibile leggere le analisi.')
    }
    return view === 'latest' ? Response.json({ insight: data?.[0] ?? null }) : Response.json({ insights: data })
  }
  return fail(400, 'Vista non valida (context, latest, history).')
}

type Finding = { budget_item_id: number; title: string; detail: string; nature: (typeof NATURES)[number]; amount_ytd: number; annual_saving: number | null }
type Idea = { title: string; detail: string }
type Memory = { summary: string; follow_ups: string[]; watch: { budget_item_id: number; note: string }[] }
type Body = { month: string; summary: string; items: Finding[]; income_ideas: Idea[]; tax_flags: Idea[]; memory: Memory }

const isStr = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max && !v.includes('\u0000')

const isMoney = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 53

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const onlyKeys = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))

function parseIdeas(raw: unknown): Idea[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_SMALL_LISTS) return null
  const out: Idea[] = []
  for (const it of raw) {
    if (!isRecord(it) || !onlyKeys(it, ['title', 'detail']) || !isStr(it.title, 120) || !isStr(it.detail, 1500)) return null
    out.push({ title: it.title, detail: it.detail })
  }
  return out
}

function parseMemory(raw: unknown): Memory | null {
  if (!isRecord(raw) || !onlyKeys(raw, ['summary', 'follow_ups', 'watch']) || !isStr(raw.summary, 3000)) return null
  if (!Array.isArray(raw.follow_ups) || raw.follow_ups.length > MAX_FOLLOW_UPS || !raw.follow_ups.every((f) => isStr(f, 300))) return null
  if (!Array.isArray(raw.watch) || raw.watch.length > MAX_WATCH) return null
  const watch: Memory['watch'] = []
  for (const w of raw.watch) {
    if (!isRecord(w) || !onlyKeys(w, ['budget_item_id', 'note']) || !isId(w.budget_item_id) || !isStr(w.note, 300)) return null
    watch.push({ budget_item_id: w.budget_item_id, note: w.note })
  }
  return { summary: raw.summary, follow_ups: raw.follow_ups as string[], watch }
}

function parse(raw: unknown): Body | null {
  if (!isRecord(raw) || !onlyKeys(raw, ['month', 'summary', 'items', 'income_ideas', 'tax_flags', 'memory'])) return null
  if (typeof raw.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw.month)) return null
  const year = Number(raw.month.slice(0, 4))
  if (year < 2000 || year > 2100 || !isStr(raw.summary, 3000)) return null
  if (!Array.isArray(raw.items) || raw.items.length > MAX_ITEMS) return null
  const items: Finding[] = []
  for (const it of raw.items) {
    if (!isRecord(it) || !onlyKeys(it, ['budget_item_id', 'title', 'detail', 'nature', 'amount_ytd', 'annual_saving'])) return null
    if (!isId(it.budget_item_id) || !isStr(it.title, 120) || !isStr(it.detail, 1500)) return null
    if (!NATURES.includes(it.nature as (typeof NATURES)[number]) || !isMoney(it.amount_ytd, 1e9)) return null
    if (it.annual_saving !== null && !isMoney(it.annual_saving, 10_000_000)) return null
    items.push({ budget_item_id: it.budget_item_id, title: it.title, detail: it.detail, nature: it.nature as Finding['nature'], amount_ytd: it.amount_ytd, annual_saving: it.annual_saving })
  }
  const income_ideas = parseIdeas(raw.income_ideas)
  const tax_flags = parseIdeas(raw.tax_flags)
  const memory = parseMemory(raw.memory)
  if (!income_ideas || !tax_flags || !memory) return null
  return { month: raw.month, summary: raw.summary, items, income_ideas, tax_flags, memory }
}

export async function POST(request: Request): Promise<Response> {
  if (!authorized(request)) return fail(401, 'Non autorizzato.')
  const client = db()
  if (!client) return fail(500, 'Configurazione del server incompleta.')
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
  const body = parse(raw)
  if (!body) return fail(400, 'Contenuto non valido.')

  // Il mese analizzato deve essere l'ultimo mese chiuso: niente analisi di mesi a caso.
  const ctx = await client.rpc('ai_context', { p_today: today() })
  if (ctx.error) {
    console.error('ai_context failed', ctx.error.code)
    return fail(500, 'Impossibile verificare il mese.')
  }
  if ((ctx.data as { last_closed_month?: string | null } | null)?.last_closed_month !== body.month) {
    return fail(400, 'Il mese non è l\'ultimo mese chiuso.')
  }

  // Ogni voce citata deve esistere davvero.
  const ids = [...new Set([...body.items.map((i) => i.budget_item_id), ...body.memory.watch.map((w) => w.budget_item_id)])]
  if (ids.length > 0) {
    const found = await client.from('budget_items').select('id').in('id', ids)
    if (found.error) {
      console.error('budget_items read failed', found.error.code)
      return fail(500, 'Impossibile verificare le voci.')
    }
    const known = new Set((found.data ?? []).map((r: { id: number }) => r.id))
    if (ids.some((id) => !known.has(id))) return fail(400, 'Una voce citata non esiste.')
  }

  const { error } = await client.from('insights').upsert(
    {
      month: `${body.month}-01`,
      payload: { summary: body.summary, items: body.items, income_ideas: body.income_ideas, tax_flags: body.tax_flags },
      memory: body.memory,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'month' },
  )
  if (error) {
    console.error('insights upsert failed', error.code)
    return fail(500, 'Impossibile salvare l\'analisi.')
  }
  return Response.json({ ok: true, month: body.month }, { status: 201 })
}

export function PUT(): Response { return fail(405, 'Metodo non consentito.', { Allow: 'GET, POST' }) }
export const PATCH = PUT
export const DELETE = PUT
