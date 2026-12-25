import type { BudgetItem, MacroArea, RevenueForecast } from 'budget-planner-shared'
import { monthName } from './months.ts'

/** Un mese di un anno. */
export interface YearMonth {
  year: number
  month: number
}

type Collectable = Pick<RevenueForecast, 'id' | 'days' | 'daily_rate' | 'work_year' | 'work_month' | 'collection_year' | 'collection_month'>

export const toIndex = ({ year, month }: YearMonth) => year * 12 + (month - 1)
export const fromIndex = (index: number): YearMonth => ({ year: Math.floor(index / 12), month: (index % 12) + 1 })
export const workMonthOf = (f: Collectable): YearMonth => ({ year: f.work_year, month: f.work_month })
export const collectionMonthOf = (f: Collectable): YearMonth => ({ year: f.collection_year, month: f.collection_month })

/** "dicembre 2026" */
export const monthLabel = ({ year, month }: YearMonth) => `${monthName(month)} ${year}`

export const monthOfDate = (isoDate: string): YearMonth => ({ year: Number(isoDate.slice(0, 4)), month: Number(isoDate.slice(5, 7)) })

// In centesimi interi e arrotondando come il database (metà verso l'alto): giorni e tariffa hanno due decimali.
const forecastCents = (f: Pick<RevenueForecast, 'days' | 'daily_rate'>) => Math.round((Math.round(f.days * 100) * Math.round(f.daily_rate * 100)) / 100)

export const forecastAmount = (f: Pick<RevenueForecast, 'days' | 'daily_rate'>) => forecastCents(f) / 100

export const totalAmount = (forecasts: readonly Pick<RevenueForecast, 'days' | 'daily_rate'>[]) =>
  forecasts.reduce((sum, f) => sum + forecastCents(f), 0) / 100

/** Per mese di incasso, poi di lavoro. */
export function sortByCollection<T extends Collectable>(forecasts: readonly T[]): T[] {
  return [...forecasts].sort(
    (a, b) => toIndex(collectionMonthOf(a)) - toIndex(collectionMonthOf(b)) || toIndex(workMonthOf(a)) - toIndex(workMonthOf(b)) || a.id - b.id,
  )
}

export function isClosed(closed: readonly YearMonth[], value: YearMonth): boolean {
  return closed.some((c) => c.year === value.year && c.month === value.month)
}

/** I primi `count` mesi non chiusi a partire da `from` (compreso). */
export function openMonths(from: YearMonth, closed: readonly YearMonth[], count: number): YearMonth[] {
  const result: YearMonth[] = []
  for (let index = toIndex(from); result.length < count && index < toIndex(from) + count + closed.length + 1; index++) {
    const value = fromIndex(index)
    if (!isClosed(closed, value)) result.push(value)
  }
  return result
}

/** Commento proposto per il movimento di una previsione: "Incasso di ottobre 2026". */
export const collectionComment = (f: Collectable) => `Incasso di ${monthLabel(workMonthOf(f))}`

/** La previsione proposta per un'entrata appena salvata: quella con lo stesso importo (la prima da incassare). */
export function suggestForecast(open: readonly Collectable[], amount: number): number | null {
  return sortByCollection(open).find((f) => Math.round(forecastAmount(f) * 100) === Math.round(amount * 100))?.id ?? null
}

/** I clienti: le voci di entrata delle macro-aree professionali, nell'ordine delle anagrafiche. */
export function clientItems(
  areas: readonly Pick<MacroArea, 'id' | 'is_professional'>[],
  items: readonly BudgetItem[],
): BudgetItem[] {
  const professional = new Set(areas.filter((a) => a.is_professional).map((a) => a.id))
  return items
    .filter((i) => i.kind === 'income' && professional.has(i.macro_area_id))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
}

/** Entrata netta di un movimento di una voce di entrata (un rimborso si sottrae). */
export const incomeValue = (t: { type: string; amount: number }) => (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0)

export const sumIncome = (transactions: readonly { type: string; amount: number }[]) =>
  transactions.reduce((sum, t) => sum + Math.round(incomeValue(t) * 100), 0) / 100

/** Avvisi sul formato (non bloccano il salvataggio). `undefined` se il campo è vuoto o plausibile. */
export function vatNumberWarning(text: string): string | undefined {
  const value = text.replace(/\s/g, '').toUpperCase().replace(/^IT/, '')
  return value === '' || /^\d{11}$/.test(value) ? undefined : 'Una partita IVA italiana ha 11 cifre: controlla.'
}

export function taxCodeWarning(text: string): string | undefined {
  const value = text.replace(/\s/g, '').toUpperCase()
  return value === '' || /^(\d{11}|[A-Z0-9]{16})$/.test(value) ? undefined : 'Il codice fiscale ha 16 caratteri (11 cifre per le società): controlla.'
}

export function emailWarning(text: string): string | undefined {
  const value = text.trim()
  return value === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? undefined : 'L\'indirizzo email sembra incompleto: controlla.'
}
