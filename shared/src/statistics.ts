import { eurosToCents } from './cents.ts'

/** Movimento ridotto a ciò che serve alle statistiche (importo in euro, positivo). */
export interface StatTransaction {
  type: 'expense' | 'income' | 'transfer'
  /** `YYYY-MM-DD`. */
  date: string
  amount: number
  accountId: number
  categoryId: number | null
  budgetItemId: number | null
}

export interface StatContext {
  itemOfCategory: ReadonlyMap<number, number>
  areaOfItem: ReadonlyMap<number, number>
  kindOfItem: ReadonlyMap<number, 'income' | 'expense'>
}

export interface StatFilters {
  /** 1-12, o `null` per tutto l'anno. */
  month: number | null
  areaId: number | null
  itemId: number | null
  categoryId: number | null
  accountId: number | null
  type: 'expense' | 'income' | 'both'
}

const monthOf = (date: string) => Number(date.slice(5, 7))
const itemOf = (t: StatTransaction, ctx: StatContext): number | null =>
  t.budgetItemId ?? (t.categoryId === null ? null : (ctx.itemOfCategory.get(t.categoryId) ?? null))

/** Movimenti che passano i filtri; i trasferimenti non sono mai né entrate né uscite. */
export function filterStatTransactions(transactions: readonly StatTransaction[], ctx: StatContext, filters: StatFilters): StatTransaction[] {
  return transactions.filter((t) => {
    if (t.type === 'transfer') return false
    if (filters.type !== 'both' && t.type !== filters.type) return false
    if (filters.month !== null && monthOf(t.date) !== filters.month) return false
    if (filters.accountId !== null && t.accountId !== filters.accountId) return false
    if (filters.categoryId !== null && t.categoryId !== filters.categoryId) return false
    const item = itemOf(t, ctx)
    if (filters.itemId !== null && item !== filters.itemId) return false
    if (filters.areaId !== null && (item === null || ctx.areaOfItem.get(item) !== filters.areaId)) return false
    return true
  })
}

export interface StatTotals {
  incomeCents: number
  expenseCents: number
}

export function totalsOf(transactions: readonly StatTransaction[]): StatTotals {
  let incomeCents = 0
  let expenseCents = 0
  for (const t of transactions) {
    if (t.type === 'income') incomeCents += eurosToCents(t.amount)
    else if (t.type === 'expense') expenseCents += eurosToCents(t.amount)
  }
  return { incomeCents, expenseCents }
}

/** Entrate e uscite per ciascuno dei 12 mesi. */
export function monthlyTotals(transactions: readonly StatTransaction[]): (StatTotals & { month: number })[] {
  return Array.from({ length: 12 }, (_, i) => ({ month: i + 1, ...totalsOf(transactions.filter((t) => monthOf(t.date) === i + 1)) }))
}

export interface BreakdownArea {
  areaId: number | null
  totalCents: number
  items: { itemId: number | null; totalCents: number }[]
}

/** Quanto pesa ogni gruppo (e ogni sua voce) sul totale di uscite o entrate, dal più grande. */
export function breakdownByArea(transactions: readonly StatTransaction[], ctx: StatContext, type: 'expense' | 'income'): BreakdownArea[] {
  const areas = new Map<number | null, { total: number; items: Map<number | null, number> }>()
  for (const t of transactions) {
    if (t.type !== type) continue
    const item = itemOf(t, ctx)
    const areaId = item === null ? null : (ctx.areaOfItem.get(item) ?? null)
    const cents = eurosToCents(t.amount)
    const area = areas.get(areaId) ?? { total: 0, items: new Map() }
    area.total += cents
    area.items.set(item, (area.items.get(item) ?? 0) + cents)
    areas.set(areaId, area)
  }
  return [...areas.entries()]
    .map(([areaId, a]) => ({
      areaId,
      totalCents: a.total,
      items: [...a.items.entries()].map(([itemId, totalCents]) => ({ itemId, totalCents })).sort((x, y) => y.totalCents - x.totalCents),
    }))
    .sort((x, y) => y.totalCents - x.totalCents)
}
