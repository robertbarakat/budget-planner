import { createHash, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// Funzione amministrativa esplicita: usa la chiave di servizio (aggira la RLS) ma è chiamata solo dalla routine mensile IA,
// autenticata con AI_ROUTINE_KEY. Legge solo `ai_summary` e la tabella `insights`, scrive solo `insights`; nessun'altra query.

const MAX_BODY_BYTES = 20_000
const MAX_RANGE_MONTHS = 36
const MAX_ITEMS = 20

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

function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const monthsBetween = (a: string, b: string) =>
  (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) return fail(401, 'Non autorizzato.')
  const client = db()
  if (!client) return fail(500, 'Configurazione del server incompleta.')
  const url = new URL(request.url)
  if (url.searchParams.get('saved') === '1') {
    const { data, error } = await client.from('insights').select('year, payload, updated_at').order('year')
    if (error) {
      console.error('insights read failed', error.code)
      return fail(500, 'Impossibile leggere le analisi.')
    }
    return Response.json({ insights: data })
  }
  const from = url.searchParams.get('from') ?? ''
  const to = url.searchParams.get('to') ?? ''
  if (!isRealDate(from) || !isRealDate(to) || from > to) return fail(400, 'Intervallo di date non valido.')
  if (monthsBetween(from, to) > MAX_RANGE_MONTHS) return fail(400, 'Intervallo troppo lungo (massimo 36 mesi).')
  const { data, error } = await client.rpc('ai_summary', { p_from: from, p_to: to })
  if (error) {
    console.error('ai_summary failed', error.code)
    return fail(500, 'Impossibile leggere il riepilogo.')
  }
  return Response.json(data)
}

type Item = { title: string; detail: string; area: string; kind: 'fixed' | 'reducible'; annual_saving: number | null }
type Body = { year: number; summary: string; total_spent: number; items: Item[] }

const isStr = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max && !v.includes('\u0000')

const isMoney = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max

function parse(raw: unknown): Body | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !['year', 'summary', 'total_spent', 'items'].includes(k))) return null
  if (typeof o.year !== 'number' || !Number.isInteger(o.year) || o.year < 2000 || o.year > 2100) return null
  if (!isStr(o.summary, 1500) || !isMoney(o.total_spent, 1e9)) return null
  if (!Array.isArray(o.items) || o.items.length > MAX_ITEMS) return null
  const items: Item[] = []
  for (const it of o.items) {
    if (typeof it !== 'object' || it === null || Array.isArray(it)) return null
    const r = it as Record<string, unknown>
    if (Object.keys(r).some((k) => !['title', 'detail', 'area', 'kind', 'annual_saving'].includes(k))) return null
    if (!isStr(r.title, 120) || !isStr(r.detail, 600) || !isStr(r.area, 80)) return null
    if (r.kind !== 'fixed' && r.kind !== 'reducible') return null
    const s = r.annual_saving
    if (s !== null && !isMoney(s, 10_000_000)) return null
    items.push({ title: r.title, detail: r.detail, area: r.area, kind: r.kind, annual_saving: s })
  }
  return { year: o.year, summary: o.summary, total_spent: o.total_spent, items }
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
  const { error } = await client
    .from('insights')
    .upsert(
      { year: body.year, payload: { summary: body.summary, total_spent: body.total_spent, items: body.items }, updated_at: new Date().toISOString() },
      { onConflict: 'year' },
    )
  if (error) {
    console.error('insights upsert failed', error.code)
    return fail(500, 'Impossibile salvare i suggerimenti.')
  }
  return Response.json({ ok: true, year: body.year }, { status: 201 })
}

export function PUT(): Response { return fail(405, 'Metodo non consentito.', { Allow: 'GET, POST' }) }
export const PATCH = PUT
export const DELETE = PUT
