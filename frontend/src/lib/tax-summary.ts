import { computeSubstituteTax, computeTaxableBaseAndInps, eurosToCents, percentOfCents } from 'budget-planner-shared'
import { formatAbsoluteAmount } from './format-amount.ts'
import type { RowOf } from '../api/base-service.ts'
import type { AdvanceMethod } from './tax-parameters-form.ts'

export interface TaxSummaryParameters {
  profitabilityCoefficient: number
  inpsRate: number
  substituteTaxRate: number
  activityStartYear: number
  firstAdvanceDueDate: string
  secondAdvanceDueDate: string
  firstAdvanceMethod: AdvanceMethod
  secondAdvanceMethod: AdvanceMethod
  /** Percentuale del dovuto per ogni acconto, distinta per tributo (la decide l'utente). */
  substituteTaxFirstAdvancePercent: number
  substituteTaxSecondAdvancePercent: number
  inpsFirstAdvancePercent: number
  inpsSecondAdvancePercent: number
}

/** Parametri di un anno pronti per il calcolo; null se mancano o non hanno le date degli acconti. */
export function toSummaryParameters(p: RowOf<'tax_parameters'> | null | undefined): TaxSummaryParameters | null {
  if (!p || !p.first_advance_due_date || !p.second_advance_due_date) return null
  return {
    profitabilityCoefficient: p.profitability_coefficient,
    inpsRate: p.inps_rate,
    substituteTaxRate: p.substitute_tax_rate,
    activityStartYear: p.activity_start_year,
    firstAdvanceDueDate: p.first_advance_due_date,
    secondAdvanceDueDate: p.second_advance_due_date,
    firstAdvanceMethod: p.first_advance_method,
    secondAdvanceMethod: p.second_advance_method,
    substituteTaxFirstAdvancePercent: p.substitute_tax_first_advance_percent,
    substituteTaxSecondAdvancePercent: p.substitute_tax_second_advance_percent,
    inpsFirstAdvancePercent: p.inps_first_advance_percent,
    inpsSecondAdvancePercent: p.inps_second_advance_percent,
  }
}

/** Importo in euro con il testo che spiega come ci siamo arrivati; `amount` è null se non si può calcolare. */
export interface TaxLine {
  /** Da versare (al netto del credito scalato). */
  amount: number | null
  explanation: string
  /** Quanto direbbe il calcolo (al netto del credito); uguale ad `amount` se non c'è un valore già deciso. */
  computed: number | null
  /** Credito scalato su questo acconto. */
  credit: number
}

export type TaxKind = 'substituteTax' | 'inps'

/** Credito dell'anno prima che l'utente ha deciso di scalare sul primo e sul secondo acconto. */
export interface AppliedCredit {
  first: number
  second: number
}

export interface AdvanceSummary {
  position: 'first' | 'second'
  dueDate: string
  method: AdvanceMethod
  substituteTax: TaxLine
  inps: TaxLine
}

export interface TaxSummary {
  /** Incassi professionali reali dell'anno, fino a oggi. */
  collectionsToDate: number
  /** Incassi stimati a fine anno (mesi chiusi reali, mesi aperti dal budget): base di tutti i calcoli. */
  collections: number
  taxableBase: number
  inpsDue: number
  /** INPS pagata nell'anno: saldo dell'anno prima + acconti dell'anno (versati o previsti). Si deduce dall'imponibile. */
  inpsPaid: number
  /** Imposta che si paga nell'anno: saldo dell'anno prima + acconti dell'anno (versati o previsti). Solo per il riepilogo. */
  substituteTaxInYear: number
  substituteTax: number
  advances: AdvanceSummary[]
  /** Saldo = dovuto - acconti; null se un acconto non è calcolabile. */
  substituteTaxBalance: number | null
  inpsBalance: number | null
  /** Versato in eccesso rispetto al dovuto dell'anno (acconti + credito scalato - dovuto), per tributo. */
  substituteTaxExcess: number
  inpsExcess: number
}

export interface TaxSummaryInput {
  year: number
  parameters: TaxSummaryParameters
  /** Entrate professionali reali dell'anno (euro, date `YYYY-MM-DD`). */
  incomes: readonly { date: string; amount: number }[]
  /** Incassi stimati a fine anno (euro), da `estimateCollections`. */
  estimatedCollections: number
  /** Saldo dell'anno prima pagato in quest'anno (capitale, euro), da `priorBalances`. */
  priorBalances: { substituteTax: number; inps: number }
  /** Dovuto dell'anno prima (euro), per il metodo storico; null se non c'è. */
  previous: { substituteTax: number; inpsDue: number } | null
  /** Acconti già decisi (rate, versati o modificati a mano), per posizione (primo, secondo); `undefined` = segue il calcolo. */
  confirmedAdvances?: { substituteTax: readonly (number | undefined)[]; inps: readonly (number | undefined)[] }
  /** Credito scalato sugli acconti: conta come già versato nel saldo dell'anno, una volta sola. */
  appliedCredit?: { substituteTax: AppliedCredit; inps: AppliedCredit }
}

const pct = (n: number) => String(n).replace('.', ',')
const toEuros = (cents: number) => cents / 100
const fmt = (euros: number) => formatAbsoluteAmount(euros)

/** Incassi stimati a fine anno: per l'anno in corso mesi chiusi reali + mesi aperti dal budget; per gli anni passati i reali. */
export function estimateCollections(
  year: number,
  currentYear: number,
  incomes: readonly { date: string; amount: number }[],
  forecast: readonly { month: number; amount: number }[],
  closedMonths: readonly number[],
): number {
  const total = (values: number[]) => eurosToCents(values.reduce((s, v) => s + v, 0)) / 100
  if (year < currentYear) return total(incomes.map((i) => i.amount))
  const closed = new Set(closedMonths)
  return total([
    ...incomes.filter((i) => closed.has(Number(i.date.slice(5, 7)))).map((i) => i.amount),
    ...forecast.filter((f) => !closed.has(f.month)).map((f) => f.amount),
  ])
}

/** Saldo dell'anno prima che si paga nell'anno `year` (solo capitale): righe delle rate e scadenze singole, versate o previste. */
export function priorBalances(
  deadlines: readonly { tax_type: string; due_date: string; amount: number; installment_id: number | null }[],
  installments: readonly { tax_type: string; due_date: string; principal: number }[],
  year: number,
): { substituteTax: number; inps: number } {
  const inYear = (date: string) => Number(date.slice(0, 4)) === year
  const sum = (balance: string) =>
    (installments.filter((i) => i.tax_type === balance && inYear(i.due_date)).reduce((s, i) => s + eurosToCents(Number(i.principal)), 0) +
      deadlines.filter((d) => d.installment_id === null && d.tax_type === balance && inYear(d.due_date)).reduce((s, d) => s + eurosToCents(Number(d.amount)), 0)) /
    100
  return { substituteTax: sum('substitute_tax_balance'), inps: sum('inps_balance') }
}

/**
 * Importi degli acconti dell'anno già decisi, per posizione (primo, secondo):
 * - il primo acconto pagato a rate vale la somma del capitale delle rate;
 * - le scadenze singole valgono se sono versate (movimento collegato) o modificate a mano; primo o secondo lo dice
 *   `advance_position`, mai la data (che si può cambiare nei parametri anche dopo il versamento).
 */
export function confirmedAdvanceAmounts(
  deadlines: readonly { reference_year: number; tax_type: string; amount: number; transaction_id: number | null; installment_id: number | null; is_amount_manual: boolean; advance_position: number | null }[],
  installments: readonly { tax_type: string; reference_year: number; principal: number }[],
  year: number,
): { substituteTax: (number | undefined)[]; inps: (number | undefined)[] } {
  const of = (type: string) => {
    const result: (number | undefined)[] = [undefined, undefined]
    const scheduled = installments.filter((i) => i.tax_type === type && i.reference_year === year).reduce((s, i) => s + eurosToCents(Number(i.principal)), 0)
    if (scheduled > 0) result[0] = scheduled / 100
    for (const d of deadlines) {
      if (d.installment_id !== null || d.reference_year !== year || d.tax_type !== type) continue
      if (d.transaction_id === null && !d.is_amount_manual) continue
      const index = (d.advance_position ?? 0) - 1
      if (index < 0 || (index === 0 && result[0] !== undefined)) continue
      result[index] = Number(d.amount)
    }
    return result
  }
  return { substituteTax: of('substitute_tax_advance'), inps: of('inps_advance') }
}

/**
 * Riepilogo fiscale dell'anno su incassi stimati a fine anno.
 * Acconto storico = percentuale del dovuto dell'anno scorso. Acconto previsionale = percentuale cumulata del dovuto stimato
 * meno quanto è già previsto (con 50 + 50 il secondo acconto chiude l'anno, senza eccedenze).
 * Imposta = aliquota × (base - INPS pagata nell'anno), con INPS pagata = saldo dell'anno prima + acconti INPS dell'anno.
 */
export function buildTaxSummary(input: TaxSummaryInput): TaxSummary {
  const { year, parameters: p } = input
  const rates = { profitabilityCoefficient: p.profitabilityCoefficient, inpsRate: p.inpsRate }
  const toDateCents = eurosToCents(input.incomes.reduce((sum, i) => sum + i.amount, 0))
  const estimatedCents = eurosToCents(input.estimatedCollections)
  const { taxableBaseCents, inpsDueCents } = computeTaxableBaseAndInps(estimatedCents, rates)

  const noAdvances = year <= p.activityStartYear
  const methods = [p.firstAdvanceMethod, p.secondAdvanceMethod]
  const percents: Record<TaxKind, number[]> = {
    substituteTax: [p.substituteTaxFirstAdvancePercent, p.substituteTaxSecondAdvancePercent],
    inps: [p.inpsFirstAdvancePercent, p.inpsSecondAdvancePercent],
  }
  const creditOf = (tax: TaxKind): number[] => {
    const credit = input.appliedCredit?.[tax]
    return [eurosToCents(credit?.first ?? 0), eurosToCents(credit?.second ?? 0)]
  }

  const advancesOf = (tax: TaxKind, dueCents: number, previousDue: number | null): TaxLine[] => {
    // Quanto è già previsto: versato o da versare, più il credito scalato (altrimenti il previsionale lo richiederebbe di nuovo).
    let committed = 0
    return [0, 1].map((i) => {
      const percent = percents[tax][i] ?? 0
      let grossCents: number | null
      let explanation: string
      if (noAdvances) {
        grossCents = 0
        explanation = 'Primo anno di attività: nessun acconto dovuto.'
      } else if (methods[i] === 'historic') {
        grossCents = previousDue === null ? null : percentOfCents(eurosToCents(previousDue), percent)
        explanation =
          previousDue === null
            ? "Storico: manca il dovuto dell'anno scorso (parametri o incassi), importo non calcolabile."
            : `Storico: ${pct(percent)}% del dovuto dell'anno scorso (${fmt(previousDue)}).`
      } else {
        const cumulative = Math.min(100, percents[tax].slice(0, i + 1).reduce((a, b) => a + b, 0))
        grossCents = Math.max(0, percentOfCents(dueCents, cumulative) - committed)
        explanation = `Previsionale: ${pct(cumulative)}% del dovuto dell'anno (${fmt(toEuros(dueCents))}) meno ${fmt(toEuros(committed))} già previsti.`
      }
      const creditCents = noAdvances ? 0 : (creditOf(tax)[i] ?? 0)
      const computedCents = grossCents === null ? null : Math.max(0, grossCents - creditCents)
      if (creditCents > 0) explanation += ` Meno ${fmt(toEuros(creditCents))} di credito scalato.`
      const saved = noAdvances ? undefined : input.confirmedAdvances?.[tax][i]
      const amount = saved ?? (computedCents === null ? null : toEuros(computedCents))
      if (saved !== undefined) explanation = `Già deciso (rate, versato o modificato a mano): ${fmt(saved)}.`
      committed += eurosToCents(amount ?? 0) + creditCents
      return { amount, explanation, computed: computedCents === null ? null : toEuros(computedCents), credit: toEuros(creditCents) }
    })
  }

  const inpsAdvances = advancesOf('inps', inpsDueCents, input.previous?.inpsDue ?? null)
  const inpsInYearCents = eurosToCents(input.priorBalances.inps) + inpsAdvances.reduce((s, l) => s + eurosToCents(l.amount ?? 0), 0)
  const tax = computeSubstituteTax({
    year,
    taxableBaseCents,
    substituteTaxRate: p.substituteTaxRate,
    inpsPayments: inpsInYearCents > 0 ? [{ amountCents: inpsInYearCents, paymentDate: `${year}-12-31` }] : [],
    deductInstalments: true,
  })
  const taxAdvances = advancesOf('substituteTax', tax.taxCents, input.previous?.substituteTax ?? null)

  const advances: AdvanceSummary[] = [0, 1].map((i) => ({
    position: i === 0 ? 'first' : 'second',
    dueDate: i === 0 ? p.firstAdvanceDueDate : p.secondAdvanceDueDate,
    method: methods[i] ?? 'forecast',
    substituteTax: taxAdvances[i] as TaxLine,
    inps: inpsAdvances[i] as TaxLine,
  }))

  // Versato o previsto sull'anno = acconti + credito scalato.
  const covered = (lines: readonly TaxLine[]) => lines.reduce((s, l) => s + eurosToCents(l.amount ?? 0) + eurosToCents(l.credit), 0)
  const balance = (dueCents: number, lines: readonly TaxLine[]): number | null =>
    lines.some((l) => l.amount === null) ? null : toEuros(Math.max(0, dueCents - covered(lines)))
  const excess = (dueCents: number, lines: readonly TaxLine[]) => toEuros(Math.max(0, covered(lines) - dueCents))
  return {
    collectionsToDate: toEuros(toDateCents),
    collections: toEuros(estimatedCents),
    taxableBase: toEuros(taxableBaseCents),
    inpsDue: toEuros(inpsDueCents),
    inpsPaid: toEuros(tax.inpsPaidInYearCents),
    substituteTaxInYear: toEuros(eurosToCents(input.priorBalances.substituteTax) + taxAdvances.reduce((s, l) => s + eurosToCents(l.amount ?? 0), 0)),
    substituteTax: toEuros(tax.taxCents),
    advances,
    substituteTaxBalance: balance(tax.taxCents, taxAdvances),
    inpsBalance: balance(inpsDueCents, inpsAdvances),
    substituteTaxExcess: excess(tax.taxCents, taxAdvances),
    inpsExcess: excess(inpsDueCents, inpsAdvances),
  }
}

/** Entrate dell'anno che contano come incassi professionali: voce (diretta o della categoria) in una macro-area `is_professional`. */
export function selectProfessionalIncomes(
  transactions: readonly { type: string; transaction_date: string; amount: number; budget_item_id: number | null; category_id: number | null }[],
  categories: readonly { id: number; budget_item_id: number }[],
  budgetItems: readonly { id: number; macro_area_id: number }[],
  macroAreas: readonly { id: number; is_professional: boolean }[],
): { date: string; amount: number }[] {
  const professional = new Set(macroAreas.filter((m) => m.is_professional).map((m) => m.id))
  const itemArea = new Map(budgetItems.map((i) => [i.id, i.macro_area_id]))
  const categoryItem = new Map(categories.map((c) => [c.id, c.budget_item_id]))
  return transactions.flatMap((t) => {
    if (t.type !== 'income') return []
    const itemId = t.budget_item_id ?? (t.category_id === null ? undefined : categoryItem.get(t.category_id))
    const areaId = itemId === undefined ? undefined : itemArea.get(itemId)
    return areaId !== undefined && professional.has(areaId) ? [{ date: t.transaction_date, amount: t.amount }] : []
  })
}
