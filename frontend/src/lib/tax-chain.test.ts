import { describe, expect, it } from 'vitest'
import { buildTaxChain, planCredit, type ChainCredit, type ChainDeadline, type ChainInstallment, type ChainYear } from './tax-chain.ts'
import type { TaxSummaryParameters } from './tax-summary.ts'

const parametersOf = (year: number, patch: Partial<TaxSummaryParameters> = {}): TaxSummaryParameters => ({
  profitabilityCoefficient: 67, inpsRate: 26.07, substituteTaxRate: 15, activityStartYear: 2025,
  firstAdvanceDueDate: `${year}-06-30`, secondAdvanceDueDate: `${year}-11-30`, firstAdvanceMethod: 'historic', secondAdvanceMethod: 'forecast',
  substituteTaxFirstAdvancePercent: 50, substituteTaxSecondAdvancePercent: 50, inpsFirstAdvancePercent: 40, inpsSecondAdvancePercent: 60,
  ...patch,
})
const yearData = (year: number, collections: number, patch: Partial<TaxSummaryParameters> = {}): ChainYear => ({
  year, parameters: parametersOf(year, patch), incomes: [{ date: `${year}-03-10`, amount: collections }], forecast: [], closedMonths: [3],
})
const deadline = (patch: Partial<ChainDeadline>): ChainDeadline => ({
  reference_year: 2027, tax_type: 'inps_advance', due_date: '2027-06-30', amount: 1, transaction_id: null, installment_id: null, is_amount_manual: false,
  advance_position: (patch.tax_type ?? 'inps_advance').endsWith('_advance') ? ((patch.due_date ?? '').endsWith('11-30') ? 2 : 1) : null,
  ...patch,
})
const chain = (years: ChainYear[], deadlines: ChainDeadline[] = [], rates: ChainInstallment[] = [], credits: ChainCredit[] = []) =>
  buildTaxChain(years, deadlines, rates, credits, 2028)

// Dovuto 2026: INPS 13.046,90 e imposta 3.365,81 (dati di prova), ottenuti con il secondo anno di attività.
const due = [yearData(2025, 0), yearData(2026, 74695)]

describe('buildTaxChain: passaggio d\'anno', () => {
  it('storico con percentuali distinte: INPS 40% e imposta 50% del dovuto dell\'anno prima', () => {
    const y = chain([...due, yearData(2027, 80000)]).get(2027)!
    const previous = chain(due).get(2026)!.summary
    expect(y.summary.advances[0]!.inps.amount).toBe(Math.round(previous.inpsDue * 40) / 100)
    expect(y.summary.advances[0]!.substituteTax.amount).toBe(Math.round(previous.substituteTax * 50) / 100)
  })

  it('il saldo dell\'anno prima entra subito, senza calendario: stesso risultato prima e dopo la sua scadenza', () => {
    const before = chain([...due, yearData(2027, 80000)])
    const balance = before.get(2026)!.summary.inpsBalance!
    const generated = deadline({ reference_year: 2026, tax_type: 'inps_balance', due_date: '2027-06-30', amount: balance })
    const after = chain([...due, yearData(2027, 80000)], [generated])
    expect(after.get(2027)!.summary).toEqual(before.get(2027)!.summary)
    expect(before.get(2027)!.summary.inpsPaid).toBeGreaterThan(balance)
  })

  it('un saldo salvato non aggiornato e non fissato non vince; scritto a mano o versato sì', () => {
    const paidOf = (patch: Partial<ChainDeadline>) =>
      chain([...due, yearData(2027, 80000)], [deadline({ reference_year: 2026, tax_type: 'inps_balance', amount: 100, ...patch })]).get(2027)!.summary.inpsPaid
    const computed = chain([...due, yearData(2027, 80000)]).get(2027)!.summary.inpsPaid
    expect(paidOf({})).toBe(computed)
    expect(paidOf({ is_amount_manual: true })).not.toBe(computed)
    expect(paidOf({ transaction_id: 7 })).toBe(paidOf({ is_amount_manual: true }))
  })
})

// Credito: nel 2026 acconti scritti a mano più alti del dovuto.
const over = () => {
  const base = chain(due).get(2026)!.summary
  return [
    deadline({ reference_year: 2026, tax_type: 'inps_advance', due_date: '2026-11-30', amount: base.inpsDue + 1027.05, is_amount_manual: true }),
    deadline({ reference_year: 2026, tax_type: 'substitute_tax_advance', due_date: '2026-11-30', amount: base.substituteTax + 590.93, is_amount_manual: true }),
  ]
}
const years = [...due, yearData(2027, 80000)]

describe('buildTaxChain: credito', () => {
  it('due crediti separati, visibili e non applicati da soli', () => {
    const y = chain(years, over()).get(2027)!
    expect(y.credit.inps.available).toBeGreaterThan(0)
    expect(y.credit.substituteTax.available).toBeGreaterThan(0)
    expect(y.summary.advances[0]!.inps.credit).toBe(0)
    expect(y.summary.advances[0]!.inps.amount).toBe(chain(years, over()).get(2027)!.summary.advances[0]!.inps.computed)
  })

  it('scritto a mano vince sul calcolo, zero lo azzera; il calcolo resta visibile', () => {
    const row = (manual_amount: number): ChainCredit => ({ year: 2027, tax: 'inps', manual_amount, first_amount: 0, second_amount: 0 })
    const computed = chain(years, over()).get(2027)!.credit.inps.computed
    expect(chain(years, over(), [], [row(10)]).get(2027)!.credit.inps).toMatchObject({ computed, manual: 10, available: 10 })
    expect(chain(years, over(), [], [row(0)]).get(2027)!.credit.inps.available).toBe(0)
  })

  it('applicato: riduce il primo acconto, conta come versato una volta sola, il secondo non lo richiede di nuovo', () => {
    const credits: ChainCredit[] = [{ year: 2027, tax: 'inps', manual_amount: null, first_amount: 1027.05, second_amount: 0 }]
    const without = chain(years, over()).get(2027)!.summary
    const used = chain(years, over(), [], credits).get(2027)!.summary
    expect(used.advances[0]!.inps.amount).toBe(Math.round((without.advances[0]!.inps.amount! - 1027.05) * 100) / 100)
    expect(used.advances[1]!.inps.amount).toBe(without.advances[1]!.inps.amount)
    expect(used.inpsBalance).toBe(without.inpsBalance)
    // INPS versata (e dedotta) solo per quanto si paga davvero.
    expect(used.inpsPaid).toBe(Math.round((without.inpsPaid - 1027.05) * 100) / 100)
  })

  it('il credito non usato si riporta all\'anno dopo', () => {
    const next = chain([...years, yearData(2028, 80000)], over()).get(2028)!
    const current = chain(years, over()).get(2027)!
    expect(next.credit.inps.computed).toBeCloseTo(current.credit.inps.available + current.summary.inpsExcess, 2)
  })
})

describe('planCredit', () => {
  const tax = chain(years, over()).get(2027)!
  const first = tax.summary.advances[0]!.inps.amount!

  it('prima sul primo acconto, il resto sul secondo, l\'avanzo si riporta', () => {
    expect(planCredit(tax, 'inps', 100, [], []).first).toMatchObject({ used: 100, locked: null })
    const big = planCredit(tax, 'inps', first + 50, [], [])
    expect([big.first.after, big.second.used, big.left]).toEqual([0, 50, 0])
  })

  it('primo acconto versato, scritto a mano o a rate: si scala sul secondo', () => {
    for (const patch of [{ transaction_id: 3 }, { is_amount_manual: true }]) {
      const plan = planCredit(tax, 'inps', 100, [deadline({ ...patch })], [])
      expect([plan.first.used, plan.second.used]).toEqual([0, 100])
    }
    const plan = planCredit(tax, 'inps', 100, [], [{ tax_type: 'inps_advance', reference_year: 2027, due_date: '2027-06-30', principal: 10 }])
    expect(plan.first.locked).toBe('già rateizzato')
  })

  it('scalata una parte dal primo, il resto va sul secondo', () => {
    const after = chain(years, over(), [], [{ year: 2027, tax: 'inps', manual_amount: null, first_amount: 500, second_amount: 0 }]).get(2027)!
    const plan = planCredit(after, 'inps', 527.05, [], [])
    expect(plan.first).toMatchObject({ used: 0, locked: 'credito già scalato qui' })
    expect([plan.second.used, plan.left]).toEqual([527.05, 0])
  })

  it('sul secondo quello di adesso si toglie dall\'acconto già ridotto', () => {
    const base = planCredit(tax, 'inps', 0, [], []).second.before
    const after = chain(years, over(), [], [{ year: 2027, tax: 'inps', manual_amount: null, first_amount: 500, second_amount: 100 }]).get(2027)!
    const second = planCredit(after, 'inps', 50, [], []).second
    expect([second.before, second.after]).toEqual([Math.round((base - 100) * 100) / 100, Math.round((base - 150) * 100) / 100])
  })
})

describe('buildTaxChain: scenario 2026 con rate', () => {
  it('saldo 2025 in 7 rate e primo acconto in 5 rate, secondo 8.887 + 374: 2026 a saldo zero', () => {
    const rates = (type: string, ref: number, per: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({ tax_type: type, reference_year: ref, due_date: `2026-${String(i + 6).padStart(2, '0')}-16`, principal: per }))
    const installments = [...rates('inps_balance', 2025, 2080, 7), ...rates('substitute_tax_balance', 2025, 1196.74, 7), ...rates('inps_advance', 2026, 831.98, 5), ...rates('substitute_tax_advance', 2026, 598.36, 5)]
    const second = [
      deadline({ reference_year: 2026, tax_type: 'inps_advance', due_date: '2026-11-30', amount: 8887, is_amount_manual: true }),
      deadline({ reference_year: 2026, tax_type: 'substitute_tax_advance', due_date: '2026-11-30', amount: 374, is_amount_manual: true }),
    ]
    const s = chain([yearData(2025, 83355), yearData(2026, 74695)], second, installments).get(2026)!.summary
    expect(s.advances.map((a) => a.inps.amount)).toEqual([4159.9, 8887])
    expect(s.advances.map((a) => a.substituteTax.amount)).toEqual([2991.8, 374])
    // L'F24 del secondo acconto è in euro interi (374): resta un centesimo di arrotondamento sull'imposta.
    expect([s.inpsBalance, s.substituteTaxBalance]).toEqual([0, 0.01])
  })

  it('stessi acconti con incassi a 68.815: in eccesso 1.027,05 di INPS e 590,93 di imposta', () => {
    const rates = (type: string, ref: number, per: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({ tax_type: type, reference_year: ref, due_date: `2026-${String(i + 6).padStart(2, '0')}-16`, principal: per }))
    const installments = [...rates('inps_balance', 2025, 2080, 7), ...rates('substitute_tax_balance', 2025, 1196.74, 7), ...rates('inps_advance', 2026, 831.98, 5), ...rates('substitute_tax_advance', 2026, 598.36, 5)]
    const second = [
      deadline({ reference_year: 2026, tax_type: 'inps_advance', due_date: '2026-11-30', amount: 8887, is_amount_manual: true }),
      deadline({ reference_year: 2026, tax_type: 'substitute_tax_advance', due_date: '2026-11-30', amount: 374, is_amount_manual: true }),
    ]
    const y = chain([yearData(2025, 83355), yearData(2026, 68815), yearData(2027, 80000)], second, installments).get(2027)!
    expect([y.credit.inps.available, y.credit.substituteTax.available]).toEqual([1027.05, 590.93])
  })
})
