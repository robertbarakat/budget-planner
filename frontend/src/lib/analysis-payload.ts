/** Natura di una spesa secondo l'IA: impegno già preso, contratto, tagliabile, una tantum o in linea. */
export const NATURES = ['blocked', 'contract', 'reducible', 'extraordinary', 'ok'] as const
export type Nature = (typeof NATURES)[number]

export const NATURE_LABELS: Record<Nature, string> = {
  blocked: 'Già impegnato',
  contract: 'Dipende da un contratto',
  reducible: 'Si può ridurre',
  extraordinary: 'Una tantum',
  ok: 'In linea',
}

/** Una voce dell'analisi: reale da gennaio al mese analizzato, natura e consiglio. */
export interface AnalysisItem {
  budgetItemId: number
  title: string
  detail: string
  nature: Nature
  amountYtd: number
  annualSaving: number | null
}

export interface AnalysisIdea {
  title: string
  detail: string
}

export interface MonthAnalysis {
  summary: string
  items: AnalysisItem[]
  incomeIdeas: AnalysisIdea[]
  taxFlags: AnalysisIdea[]
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isNature = (v: unknown): v is Nature => NATURES.includes(v as Nature)

function parseIdeas(raw: unknown): AnalysisIdea[] | null {
  if (!Array.isArray(raw)) return null
  const out: AnalysisIdea[] = []
  for (const r of raw) {
    if (!isRecord(r) || !isText(r.title) || !isText(r.detail)) return null
    out.push({ title: r.title, detail: r.detail })
  }
  return out
}

/**
 * Legge il `payload` di una riga di `insights` (scritto dall'endpoint, che lo ha già validato). Se la forma
 * non è quella attesa restituisce `null`, così la pagina mostra un messaggio invece di rompersi.
 */
export function parseAnalysis(payload: unknown): MonthAnalysis | null {
  if (!isRecord(payload) || !isText(payload.summary) || !Array.isArray(payload.items)) return null
  const items: AnalysisItem[] = []
  for (const raw of payload.items) {
    if (!isRecord(raw) || !isText(raw.title) || !isText(raw.detail) || !isNature(raw.nature)) return null
    if (typeof raw.budget_item_id !== 'number' || !Number.isInteger(raw.budget_item_id)) return null
    if (!isAmount(raw.amount_ytd) || (raw.annual_saving !== null && !isAmount(raw.annual_saving))) return null
    items.push({ budgetItemId: raw.budget_item_id, title: raw.title, detail: raw.detail, nature: raw.nature, amountYtd: raw.amount_ytd, annualSaving: raw.annual_saving })
  }
  const incomeIdeas = parseIdeas(payload.income_ideas)
  const taxFlags = parseIdeas(payload.tax_flags)
  if (!incomeIdeas || !taxFlags) return null
  return { summary: payload.summary, items, incomeIdeas, taxFlags }
}
