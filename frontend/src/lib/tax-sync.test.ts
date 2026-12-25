import { describe, expect, it } from 'vitest'
import type { F24TaxType } from 'budget-planner-shared'
import { chainFromSnapshot, planTaxSync, type TaxSnapshot, type TaxSyncPlan } from './tax-sync.ts'

const NOW = 2027
const parameters = (year: number, patch: object = {}) => ({
  id: year, year, profitability_coefficient: 67, inps_rate: 26.07, substitute_tax_rate: 15, is_startup: false, has_other_pension_coverage: false,
  activity_start_year: 2025, created_at: '', first_advance_due_date: `${year}-06-30`, second_advance_due_date: `${year}-11-30`,
  first_advance_method: 'historic', second_advance_method: 'forecast', substitute_tax_first_advance_percent: 50, substitute_tax_second_advance_percent: 50,
  inps_first_advance_percent: 40, inps_second_advance_percent: 60, ...patch,
}) as TaxSnapshot['parameters'][number]
type Deadline = TaxSnapshot['deadlines'][number]
const deadline = (id: number, tax_type: F24TaxType, reference_year: number, due_date: string, amount: number, patch: Partial<Deadline> = {}): Deadline => ({
  id, tax_type, reference_year, due_date, amount, transaction_id: null, installment_id: null, is_amount_manual: false, created_at: '',
  advance_position: tax_type.endsWith('_advance') ? (due_date.slice(5, 7) === '11' ? 2 : 1) : null, ...patch,
})
const allMonths = (year: number, to = 12) => Array.from({ length: to }, (_, i) => ({ year, month: i + 1 }))

/** 2025 e 2026 chiusi, 2027 aperto con 30.000 già incassati e 50.000 previsti. */
const snapshot = (patch: Partial<TaxSnapshot> = {}): TaxSnapshot => ({
  version: 'v', parameters: [parameters(2025), parameters(2026), parameters(2027)],
  deadlines: [
    deadline(1, 'inps_advance', 2026, '2026-11-30', 10000, { transaction_id: 1 }),
    deadline(2, 'substitute_tax_advance', 2026, '2026-11-30', 100, { transaction_id: 2 }),
    deadline(3, 'inps_advance', 2026, '2026-06-30', 1000, { transaction_id: 3 }),
    deadline(4, 'substitute_tax_advance', 2026, '2026-06-30', 100, { transaction_id: 4 }),
  ],
  installments: [], credits: [],
  closed_months: [...allMonths(2025), ...allMonths(2026), { year: 2027, month: 1 }],
  incomes: [{ date: '2025-05-10', amount: 83355 }, { date: '2026-05-10', amount: 74695 }, { date: '2027-01-20', amount: 30000 }],
  forecast: [{ year: 2027, month: 1, amount: 30000 }, { year: 2027, month: 3, amount: 50000 }],
  roles: { substitute_tax: 1, inps: 2, substitute_tax_interest: 3, inps_interest: 4 },
  tax_entries: [], ...patch,
})

/** Applica il piano come fa `sync_taxes`. */
function apply(s: TaxSnapshot, plan: TaxSyncPlan): TaxSnapshot {
  let next = Math.max(0, ...s.deadlines.map((d) => d.id)) + 1
  const closed = new Set(s.closed_months.map((m) => `${m.year}|${m.month}`))
  return {
    ...s,
    deadlines: [
      ...s.deadlines.filter((d) => !plan.changes.delete.includes(d.id)).map((d) => ({ ...d, ...plan.changes.update.find((u) => u.id === d.id) })),
      ...plan.changes.create.map((c) => ({ ...c, id: next++, transaction_id: null, is_amount_manual: false, created_at: '' })),
    ],
    tax_entries: plan.entries === null ? s.tax_entries : [...s.tax_entries.filter((e) => !plan.years.includes(e.year) || closed.has(`${e.year}|${e.month}`)), ...plan.entries],
  }
}
/** Ricalcola e controlla che un secondo giro non scriva più niente. */
function settle(s: TaxSnapshot): TaxSnapshot {
  const next = apply(s, planTaxSync(s, NOW))
  expect(planTaxSync(next, NOW).isEmpty).toBe(true)
  return next
}
const find = (s: TaxSnapshot, type: F24TaxType, date: string) => s.deadlines.find((d) => d.tax_type === type && d.due_date === date && d.installment_id === null)
const budget = (s: TaxSnapshot, item: number, month: number) => s.tax_entries.filter((e) => e.budget_item_id === item && e.month === month && e.year === 2027).reduce((t, e) => t + e.amount, 0)
const total = (s: TaxSnapshot, prefix: string) => Math.round(s.deadlines.filter((d) => d.tax_type.startsWith(prefix) && d.due_date.startsWith('2027')).reduce((t, d) => t + d.amount * 100, 0)) / 100

describe('planTaxSync: scadenze dall\'incassato, budget dalle previste', () => {
  const settled = settle(snapshot())
  const effective = chainFromSnapshot(settled, NOW, 'effective').get(2027)!.summary
  const planned = chainFromSnapshot(settled, NOW, 'planned').get(2027)!.summary

  it('gli F24 non contano mai le previsioni; il budget sì', () => {
    expect([effective.collections, planned.collections]).toEqual([30000, 80000])
    expect(find(settled, 'inps_advance', '2027-11-30')?.amount ?? 0).toBe(effective.advances[1]!.inps.amount)
    expect(budget(settled, 2, 11)).toBe(planned.advances[1]!.inps.amount)
    expect(planned.advances[1]!.inps.amount!).toBeGreaterThan(effective.advances[1]!.inps.amount!)
  })

  it('un centesimo di saldo è un arrotondamento: niente F24 né budget; due centesimi sì', () => {
    const balance = find(settled, 'substitute_tax_balance', '2027-06-30')!.amount
    const leaving = (left: number) => {
      const base = snapshot()
      return settle({ ...base, deadlines: base.deadlines.map((d) => (d.id === 2 ? { ...d, amount: Math.round((d.amount + balance - left) * 100) / 100 } : d)) })
    }
    const one = leaving(0.01)
    expect(chainFromSnapshot(one, NOW, 'effective').get(2026)!.summary.substituteTaxBalance).toBe(0.01)
    expect(find(one, 'substitute_tax_balance', '2027-06-30')).toBeUndefined()
    expect(budget(one, 1, 6)).toBeCloseTo(find(one, 'substitute_tax_advance', '2027-06-30')!.amount, 2)
    expect(find(leaving(0.02), 'substitute_tax_balance', '2027-06-30')?.amount).toBe(0.02)
  })

  it('acconto scritto a zero: resta zero, non va nel budget e il secondo acconto ne tiene conto; tornando al calcolo riappare', () => {
    const id = find(settled, 'inps_advance', '2027-06-30')!.id
    const before = find(settled, 'inps_advance', '2027-06-30')!.amount
    const zero = settle({ ...settled, deadlines: settled.deadlines.map((d) => (d.id === id ? { ...d, amount: 0, is_amount_manual: true } : d)) })
    expect(find(zero, 'inps_advance', '2027-06-30')).toMatchObject({ amount: 0, is_amount_manual: true })
    expect(budget(zero, 2, 6)).toBeCloseTo(find(zero, 'inps_balance', '2027-06-30')!.amount, 2)
    expect(budget(zero, 2, 11)).toBeCloseTo(budget(settled, 2, 11) + before, 0)
    const back = settle({ ...zero, deadlines: zero.deadlines.map((d) => (d.id === id ? { ...d, is_amount_manual: false } : d)) })
    expect(find(back, 'inps_advance', '2027-06-30')!.amount).toBe(before)
  })

  it('giugno: saldo 2026 e primo acconto 2027, una volta sola', () => {
    expect(settled.deadlines.filter((d) => d.due_date === '2027-06-30').map((d) => d.tax_type).sort()).toEqual(['inps_advance', 'inps_balance', 'substitute_tax_advance', 'substitute_tax_balance'])
    expect(budget(settled, 2, 6)).toBeCloseTo(find(settled, 'inps_advance', '2027-06-30')!.amount + find(settled, 'inps_balance', '2027-06-30')!.amount, 2)
  })

  it('le scadenze versate e gli anni chiusi non si toccano', () => {
    expect(settled.deadlines.slice(0, 4)).toEqual(snapshot().deadlines)
    expect(settled.tax_entries.every((e) => e.year === 2027 && e.month > 1)).toBe(true)
  })

  it('un incasso nuovo cambia l\'F24; una previsione cambia solo il budget', () => {
    const income = settle({ ...settled, incomes: [...settled.incomes, { date: '2027-02-10', amount: 10000 }] })
    expect(find(income, 'inps_advance', '2027-11-30')!.amount).toBeGreaterThan(find(settled, 'inps_advance', '2027-11-30')?.amount ?? 0)
    const plan = planTaxSync({ ...settled, forecast: [{ year: 2027, month: 3, amount: 60000 }] }, NOW)
    expect(plan.changes).toEqual({ create: [], update: [], delete: [] })
    expect(plan.entries).not.toBeNull()
  })

  it('percentuali di un solo tributo: l\'altro resta fermo', () => {
    const p = settled.parameters.map((x) => (x.year === 2027 ? { ...x, inps_first_advance_percent: 30 } : x))
    const next = settle({ ...settled, parameters: p })
    expect(find(next, 'inps_advance', '2027-06-30')!.amount).toBeLessThan(find(settled, 'inps_advance', '2027-06-30')!.amount)
    expect(find(next, 'inps_balance', '2027-06-30')).toEqual(find(settled, 'inps_balance', '2027-06-30'))
    expect(find(next, 'substitute_tax_balance', '2027-06-30')).toEqual(find(settled, 'substitute_tax_balance', '2027-06-30'))
    expect(find(next, 'substitute_tax_advance', '2027-06-30')).toEqual(find(settled, 'substitute_tax_advance', '2027-06-30'))
  })

  it('senza parametri 2027 non si crea e non si cancella nulla', () => {
    const plan = planTaxSync({ ...settled, parameters: [parameters(2025), parameters(2026)] }, NOW)
    expect(plan.isEmpty).toBe(true)
  })

  it('un dovuto non calcolabile lascia la scadenza com\'è', () => {
    const only = { ...settled, parameters: [parameters(2027)] }
    expect(planTaxSync(only, NOW).changes.delete).toEqual([])
  })

  it('scadenze superate: tolte se automatiche, mai se versate, a mano o in un mese chiuso', () => {
    const none = { ...settled, incomes: settled.incomes.filter((i) => !i.date.startsWith('2026')) }
    expect(planTaxSync(none, NOW).changes.delete).toContain(find(settled, 'inps_advance', '2027-06-30')!.id)
    for (const patch of [{ transaction_id: 9 }, { is_amount_manual: true }]) {
      const fixed = { ...none, deadlines: none.deadlines.map((d) => ({ ...d, ...patch })) }
      expect(planTaxSync(fixed, NOW).changes.delete).toEqual([])
    }
    const closedJune = { ...none, closed_months: [...none.closed_months, { year: 2027, month: 6 }] }
    const ids = settled.deadlines.filter((d) => d.due_date === '2027-06-30').map((d) => d.id)
    const plan = planTaxSync(closedJune, NOW)
    expect([...plan.changes.delete, ...plan.changes.update.map((u) => u.id)].filter((id) => ids.includes(id))).toEqual([])
    expect(plan.entries?.some((e) => e.month === 6) ?? false).toBe(false)
  })

  it('scritto a mano: resta con qualsiasi incasso, in F24 e budget; tornando al calcolo il valore è subito giusto', () => {
    const id = find(settled, 'inps_advance', '2027-06-30')!.id
    const manual = settle({ ...settled, deadlines: settled.deadlines.map((d) => (d.id === id ? { ...d, amount: 1234.5, is_amount_manual: true } : d)) })
    const more = settle({ ...manual, incomes: [...manual.incomes, { date: '2026-12-01', amount: 5000 }] })
    expect(more.deadlines.find((d) => d.id === id)!.amount).toBe(1234.5)
    expect(budget(more, 2, 6)).toBeCloseTo(1234.5 + find(more, 'inps_balance', '2027-06-30')!.amount, 2)
    const back = settle({ ...manual, deadlines: manual.deadlines.map((d) => (d.id === id ? { ...d, is_amount_manual: false } : d)) })
    expect(back.deadlines.find((d) => d.id === id)!.amount).toBe(find(settled, 'inps_advance', '2027-06-30')!.amount)
  })

  it('data cambiata nei parametri: si spostano le non versate, anche a mano; un acconto versato resta riconosciuto', () => {
    const id = find(settled, 'inps_advance', '2027-06-30')!.id
    const manual = { ...settled, deadlines: settled.deadlines.map((d) => (d.id === id ? { ...d, amount: 1234.5, is_amount_manual: true } : d)) }
    const dates = (year: number, date: string) => settled.parameters.map((x) => (x.year === year ? { ...x, first_advance_due_date: date } : x))
    const moved = settle({ ...manual, parameters: dates(2027, '2027-07-20') })
    expect(moved.deadlines.find((d) => d.id === id)).toMatchObject({ due_date: '2027-07-20', amount: 1234.5 })
    expect(moved.deadlines.some((d) => d.due_date === '2027-06-30')).toBe(false)
    expect([budget(moved, 2, 6), budget(moved, 2, 7)]).toEqual([0, expect.closeTo(1234.5 + find(moved, 'inps_balance', '2027-07-20')!.amount, 2)])

    const paid2026 = settled.parameters.map((x) => (x.year === 2026 ? { ...x, second_advance_due_date: '2026-12-01' } : x))
    expect(planTaxSync({ ...settled, parameters: paid2026 }, NOW).isEmpty).toBe(true)
  })

  it('credito scalato: l\'acconto scende in F24 e budget', () => {
    const credits = [{ id: 1, year: 2027, tax: 'inps' as const, manual_amount: 500, first_amount: 500, second_amount: 0, created_at: '' }]
    const next = settle({ ...settled, credits })
    expect(find(next, 'inps_advance', '2027-06-30')!.amount).toBeCloseTo(find(settled, 'inps_advance', '2027-06-30')!.amount - 500, 2)
  })
})

describe('planTaxSync: rate', () => {
  const settled = settle(snapshot())
  const june = settled.deadlines.filter((d) => d.due_date === '2027-06-30')
  /** Le rate dell'F24 di giugno in `count` parti: come dopo «Rateizza» (l'intero lo toglie la stessa transazione, qui lo lasciamo apposta). */
  const rates = (count: number) =>
    june.flatMap((d, line) =>
      Array.from({ length: count }, (_, i) => {
        const base = Math.floor((d.amount * 100) / count)
        const principal = (i === count - 1 ? Math.round(d.amount * 100) - base * (count - 1) : base) / 100
        return { id: 100 + line * 50 + i, plan_id: 1, number: i + 1, due_date: `2027-${String(6 + i).padStart(2, '0')}-${i === 0 ? '30' : '16'}`, amount: Math.round(principal * 100 + i) / 100, principal, interest: i / 100, is_interest_manual: false, is_principal_manual: false, tax_type: d.tax_type, reference_year: d.reference_year, created_at: '' }
      }),
    )

  it.each([2, 3, 7])('acconto intero già in calendario e budget, poi %i rate: conta una volta sola', (count) => {
    const next = settle({ ...settled, installments: rates(count) })
    expect(june.some((d) => next.deadlines.some((n) => n.id === d.id))).toBe(false)
    const interest = rates(count).reduce((s, r) => s + r.interest, 0)
    const second = (s: TaxSnapshot) => s.deadlines.filter((d) => d.due_date === '2027-11-30').reduce((t, d) => t + d.amount, 0)
    const all = (s: TaxSnapshot) => total(s, 'inps') + total(s, 'substitute')
    expect(all(next) - second(next) - interest).toBeCloseTo(all(settled) - second(settled), 2)
    const capital = (s: TaxSnapshot) => s.tax_entries.filter((e) => e.budget_item_id <= 2).reduce((t, e) => t + e.amount, 0)
    expect(capital(next)).toBeCloseTo(capital(settled), 2)
  })

  it('tolte le rate torna l\'importo intero', () => {
    const next = settle({ ...settled, installments: rates(3) })
    const back = settle({ ...next, installments: [], deadlines: next.deadlines.filter((d) => d.installment_id === null) })
    expect([total(back, 'inps'), total(back, 'substitute')]).toEqual([total(settled, 'inps'), total(settled, 'substitute')])
    expect(back.tax_entries.map((e) => e.amount).sort()).toEqual(settled.tax_entries.map((e) => e.amount).sort())
  })

  it('percentuali cambiate dopo aver rateizzato: le rate non si muovono', () => {
    const next = settle({ ...settled, installments: rates(3) })
    const p = next.parameters.map((x) => (x.year === 2027 ? { ...x, inps_first_advance_percent: 10 } : x))
    const after = settle({ ...next, parameters: p })
    expect(after.deadlines.filter((d) => d.installment_id !== null)).toEqual(next.deadlines.filter((d) => d.installment_id !== null))
    expect(find(after, 'inps_advance', '2027-06-30')).toBeUndefined()
  })
})
