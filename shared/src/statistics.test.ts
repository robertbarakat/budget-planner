import { describe, expect, it } from 'vitest'
import { breakdownByArea, filterStatTransactions, monthlyTotals, totalsOf, type StatContext, type StatFilters, type StatTransaction } from './statistics.ts'

const ctx: StatContext = {
  itemOfCategory: new Map([[100, 1]]),
  areaOfItem: new Map([[1, 10], [2, 10], [3, 20]]),
  kindOfItem: new Map([[1, 'expense'], [2, 'expense'], [3, 'income']]),
}
const all: StatFilters = { month: null, areaId: null, itemId: null, categoryId: null, accountId: null, type: 'both' }
const tx = (type: StatTransaction['type'], date: string, amount: number, o: Partial<StatTransaction> = {}): StatTransaction => ({ type, date, amount, accountId: 1, categoryId: null, budgetItemId: null, ...o })
const data = [
  tx('expense', '2026-01-10', 100, { budgetItemId: 1 }),
  tx('expense', '2026-02-10', 50.5, { categoryId: 100 }),
  tx('expense', '2026-02-11', 30, { budgetItemId: 2, accountId: 2 }),
  tx('income', '2026-02-12', 1000, { budgetItemId: 3 }),
  tx('transfer', '2026-02-13', 500, { accountId: 1 }),
]

describe('statistiche', () => {
  it('i trasferimenti non contano; entrate e uscite per mese', () => {
    const m = monthlyTotals(filterStatTransactions(data, ctx, all))
    expect(m[0]).toMatchObject({ incomeCents: 0, expenseCents: 10000 })
    expect(m[1]).toMatchObject({ incomeCents: 100000, expenseCents: 8050 })
  })
  it('filtri: mese, gruppo, conto', () => {
    expect(totalsOf(filterStatTransactions(data, ctx, { ...all, month: 2, type: 'expense' })).expenseCents).toBe(8050)
    expect(totalsOf(filterStatTransactions(data, ctx, { ...all, areaId: 20 })).incomeCents).toBe(100000)
    expect(totalsOf(filterStatTransactions(data, ctx, { ...all, accountId: 2 })).expenseCents).toBe(3000)
  })
  it('ripartizione per macro area: la categoria risale alla voce, dal più grande', () => {
    const b = breakdownByArea(filterStatTransactions(data, ctx, all), ctx, 'expense')
    expect(b).toEqual([{ areaId: 10, totalCents: 18050, items: [{ itemId: 1, totalCents: 15050 }, { itemId: 2, totalCents: 3000 }] }])
  })
})
