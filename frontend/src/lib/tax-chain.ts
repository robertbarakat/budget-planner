import { eurosToCents } from 'budget-planner-shared'
import {
  buildTaxSummary,
  confirmedAdvanceAmounts,
  estimateCollections,
  type AppliedCredit,
  type TaxKind,
  type TaxSummary,
  type TaxSummaryParameters,
} from './tax-summary.ts'

export interface ChainDeadline {
  reference_year: number
  tax_type: string
  due_date: string
  amount: number
  transaction_id: number | null
  installment_id: number | null
  is_amount_manual: boolean
  /** Primo (1) o secondo (2) acconto; null per saldi e rate. */
  advance_position: number | null
}

/** Rata di una rateizzazione, anche archiviata: archiviare nasconde e basta (importi in euro). */
export interface ChainInstallment {
  id?: number
  tax_type: string
  reference_year: number
  due_date: string
  principal: number
}

export interface ChainCredit {
  year: number
  tax: 'substitute_tax' | 'inps'
  manual_amount: number | null
  first_amount: number
  second_amount: number
}

export interface ChainYear {
  year: number
  parameters: TaxSummaryParameters | null
  incomes: readonly { date: string; amount: number }[]
  forecast: readonly { month: number; amount: number }[]
  closedMonths: readonly number[]
}

/**
 * `effective`: solo l'incassato vero, sono le tasse degli F24. `planned`: incassato più previsioni, sono le tasse del budget.
 */
export type TaxMode = 'effective' | 'planned'

export interface CreditState {
  /** Credito disponibile secondo il calcolo: eccedenza dell'anno prima più quello riportato e non usato. */
  computed: number
  /** Scritto a mano: se c'è vale al posto del calcolo. */
  manual: number | null
  available: number
  applied: AppliedCredit
}

export interface BalanceState {
  /** Saldo secondo il calcolo (null se non si può calcolare). */
  computed: number | null
  /** Saldo già deciso nel calendario dell'anno dopo (rate, versato o scritto a mano). */
  saved: number | null
  /** Il saldo deciso è scritto a mano. */
  manual: boolean
}

export interface YearTax {
  year: number
  parameters: TaxSummaryParameters
  summary: TaxSummary
  credit: Record<TaxKind, CreditState>
  balance: Record<TaxKind, BalanceState>
  /** Primo e secondo acconto scritti a mano (accanto si mostra quanto direbbe il calcolo). */
  manualAdvances: Record<TaxKind, boolean[]>
}

const DB_TAX: Record<TaxKind, 'substitute_tax' | 'inps'> = { substituteTax: 'substitute_tax', inps: 'inps' }
const KINDS: readonly TaxKind[] = ['substituteTax', 'inps']
const yearOf = (date: string) => Number(date.slice(0, 4))
const sum = (values: readonly number[]) => values.reduce((s, v) => s + eurosToCents(Number(v)), 0) / 100

/** Scadenze che il ricalcolo non può cambiare: versate o scritte a mano. */
const isFixed = (d: ChainDeadline) => d.transaction_id !== null || d.is_amount_manual

/**
 * Saldo dell'anno prima che si paga nell'anno `year`, per un tributo (solo capitale). Rate, versato e scritto a mano vincono;
 * se non ce n'è per l'anno di riferimento vale il saldo calcolato dell'anno prima (senza dover generare il calendario), e
 * solo se non si può calcolare si usano le scadenze salvate.
 */
function priorBalance(kind: TaxKind, year: number, computed: number | null, deadlines: readonly ChainDeadline[], installments: readonly ChainInstallment[]): number {
  const type = `${DB_TAX[kind]}_balance`
  const rates = installments.filter((i) => i.tax_type === type && yearOf(i.due_date) === year)
  const saved = deadlines.filter((d) => d.installment_id === null && d.tax_type === type && yearOf(d.due_date) === year)
  const fixed = saved.filter(isFixed)
  const binding = sum([...rates.map((i) => i.principal), ...fixed.map((d) => d.amount)])
  if ([...rates, ...fixed].some((r) => r.reference_year === year - 1)) return binding
  const rest = computed ?? sum(saved.filter((d) => !isFixed(d)).map((d) => d.amount))
  return sum([binding, rest])
}

/** Saldo dell'anno `year` già deciso nel calendario dell'anno dopo, o null. */
function savedBalance(kind: TaxKind, year: number, deadlines: readonly ChainDeadline[], installments: readonly ChainInstallment[]): number | null {
  const type = `${DB_TAX[kind]}_balance`
  const values = [
    ...installments.filter((i) => i.tax_type === type && i.reference_year === year).map((i) => i.principal),
    ...deadlines.filter((d) => d.installment_id === null && d.tax_type === type && d.reference_year === year && isFixed(d)).map((d) => d.amount),
  ]
  return values.length === 0 ? null : sum(values)
}

/**
 * Riepiloghi fiscali in catena, dal primo anno in poi: ogni anno riceve dal precedente il dovuto (metodo storico),
 * il saldo da pagare e il credito. Un anno senza parametri interrompe la catena.
 */
export function buildTaxChain(
  years: readonly ChainYear[],
  deadlines: readonly ChainDeadline[],
  installments: readonly ChainInstallment[],
  credits: readonly ChainCredit[],
  currentYear: number,
  mode: TaxMode = 'planned',
): Map<number, YearTax> {
  const result = new Map<number, YearTax>()
  for (const data of [...years].sort((a, b) => a.year - b.year)) {
    const p = data.parameters
    if (!p) continue
    const { year } = data
    const previous = result.get(year - 1) ?? null

    const credit = Object.fromEntries(
      KINDS.map((kind) => {
        const row = credits.find((c) => c.year === year && c.tax === DB_TAX[kind])
        const carried = previous ? Math.max(0, eurosToCents(previous.credit[kind].available) - eurosToCents(previous.credit[kind].applied.first) - eurosToCents(previous.credit[kind].applied.second)) : 0
        const excess = previous ? eurosToCents(kind === 'inps' ? previous.summary.inpsExcess : previous.summary.substituteTaxExcess) : 0
        const computed = (carried + excess) / 100
        const manual = row?.manual_amount ?? null
        const applied = { first: Number(row?.first_amount ?? 0), second: Number(row?.second_amount ?? 0) }
        return [kind, { computed, manual: manual === null ? null : Number(manual), available: manual === null ? computed : Number(manual), applied }]
      }),
    ) as Record<TaxKind, CreditState>

    const prior = (kind: TaxKind) => {
      const computed = previous ? (kind === 'inps' ? previous.summary.inpsBalance : previous.summary.substituteTaxBalance) : null
      return priorBalance(kind, year, computed, deadlines, installments)
    }

    const summary = buildTaxSummary({
      year,
      parameters: p,
      incomes: data.incomes,
      estimatedCollections: mode === 'effective' ? sum(data.incomes.map((i) => i.amount)) : estimateCollections(year, currentYear, data.incomes, data.forecast, data.closedMonths),
      priorBalances: { substituteTax: prior('substituteTax'), inps: prior('inps') },
      previous: previous ? { substituteTax: previous.summary.substituteTax, inpsDue: previous.summary.inpsDue } : null,
      confirmedAdvances: confirmedAdvanceAmounts(deadlines, installments, year),
      appliedCredit: { substituteTax: credit.substituteTax.applied, inps: credit.inps.applied },
    })

    const balanceOf = (kind: TaxKind): BalanceState => ({
      computed: kind === 'inps' ? summary.inpsBalance : summary.substituteTaxBalance,
      saved: savedBalance(kind, year, deadlines, installments),
      manual: deadlines.some((d) => d.is_amount_manual && d.reference_year === year && d.tax_type === `${DB_TAX[kind]}_balance`),
    })
    const manualOf = (kind: TaxKind) =>
      [1, 2].map((position) =>
        deadlines.some((d) => d.is_amount_manual && d.reference_year === year && d.tax_type === `${DB_TAX[kind]}_advance` && d.advance_position === position),
      )
    result.set(year, { year, parameters: p, summary, credit, balance: { substituteTax: balanceOf('substituteTax'), inps: balanceOf('inps') }, manualAdvances: { substituteTax: manualOf('substituteTax'), inps: manualOf('inps') } })
  }
  return result
}

export interface CreditPosition {
  /** Acconto prima di scalare. */
  before: number
  /** Acconto dopo aver scalato. */
  after: number
  used: number
  /** Perché non si può scalare qui (null = si può). */
  locked: string | null
}

export interface CreditPlan {
  first: CreditPosition
  second: CreditPosition
  /** Credito che resta dopo aver scalato: si riporta. */
  left: number
}

/**
 * "Scala dal prossimo acconto": `amount` è la parte di credito da togliere adesso, prima dal primo acconto e il resto dal
 * secondo. Si aggiunge a quanto già scalato. Se dal primo si è già scalato qualcosa, il resto va sul secondo. Non si scala
 * su un acconto versato, scritto a mano o (il primo) già a rate: quei valori non li cambia nessun calcolo.
 */
export function planCredit(
  tax: YearTax,
  kind: TaxKind,
  amount: number,
  deadlines: readonly ChainDeadline[],
  installments: readonly ChainInstallment[],
): CreditPlan {
  const type = `${DB_TAX[kind]}_advance`
  let rest = eurosToCents(amount)
  const [first, second] = [0, 1].map((i): CreditPosition => {
    const line = tax.summary.advances[i]?.[kind]
    const deadline = deadlines.find((d) => d.installment_id === null && d.reference_year === tax.year && d.tax_type === type && d.advance_position === i + 1)
    const locked = deadline?.transaction_id != null
      ? 'già versato'
      : deadline?.is_amount_manual
        ? 'scritto a mano'
        : i === 0 && installments.some((r) => r.tax_type === type && r.reference_year === tax.year)
          ? 'già rateizzato'
          : i === 0 && tax.credit[kind].applied.first > 0
            ? 'credito già scalato qui'
            : line?.amount == null
            ? 'non calcolabile'
            : null
    // L'acconto com'è adesso: quello mostrato, già al netto del credito scalato prima.
    const before = eurosToCents(line?.amount ?? 0)
    const used = locked ? 0 : Math.min(rest, before)
    rest -= used
    return { before: before / 100, after: (before - used) / 100, used: used / 100, locked }
  }) as [CreditPosition, CreditPosition]
  return { first, second, left: rest / 100 }
}
