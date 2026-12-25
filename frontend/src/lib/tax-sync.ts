import { eurosToCents, type F24TaxType } from 'budget-planner-shared'
import type { RowOf } from '../api/base-service.ts'
import { taxBudgetParts, type PayableDeadline, type TaxRole } from './f24-pay.ts'
import { buildTaxChain, type ChainYear, type TaxMode, type YearTax } from './tax-chain.ts'
import { toSummaryParameters, type TaxKind } from './tax-summary.ts'

/** Tutti i dati del calcolo fiscale, letti insieme dal database (`tax_snapshot`) con la loro versione. */
export interface TaxSnapshot {
  version: string
  parameters: RowOf<'tax_parameters'>[]
  deadlines: RowOf<'f24_deadlines'>[]
  installments: RowOf<'installments'>[]
  credits: RowOf<'tax_credits'>[]
  closed_months: { year: number; month: number }[]
  /** Incassi professionali reali, per giorno. */
  incomes: { date: string; amount: number }[]
  /** Righe di budget delle entrate professionali, per mese. */
  forecast: { year: number; month: number; amount: number }[]
  roles: Partial<Record<TaxRole, number>>
  /** Righe `tax` del budget. */
  tax_entries: TaxEntry[]
}

export interface TaxEntry {
  budget_item_id: number
  year: number
  month: number
  amount: number
}

export interface DeadlineCreate {
  reference_year: number
  tax_type: F24TaxType
  due_date: string
  amount: number
  advance_position: number | null
  installment_id: number | null
}

export interface TaxSyncPlan {
  changes: { create: DeadlineCreate[]; update: { id: number; due_date: string; amount: number }[]; delete: number[] }
  /** Anni di cui si riscrivono le righe `tax` dei mesi aperti. */
  years: number[]
  /** Righe volute nei mesi aperti; null se il budget è già a posto (o mancano le voci fiscali). */
  entries: TaxEntry[] | null
  /** Niente da scrivere. */
  isEmpty: boolean
}

/** Un importo intero (acconto o saldo) voluto dal calcolo; `cents` è null se non si può calcolare. */
interface Wanted {
  referenceYear: number
  taxType: F24TaxType
  position: number | null
  dueDate: string
  cents: number | null
}

const KINDS: readonly { kind: TaxKind; tax: 'substitute_tax' | 'inps' }[] = [
  { kind: 'substituteTax', tax: 'substitute_tax' },
  { kind: 'inps', tax: 'inps' },
]
const ROLES: readonly TaxRole[] = ['substitute_tax', 'inps', 'substitute_tax_interest', 'inps_interest']
const yearOf = (date: string) => Number(date.slice(0, 4))
const monthOf = (date: string) => Number(date.slice(5, 7))
const cents = (value: number) => eurosToCents(Number(value))
/** Un centesimo è un residuo di arrotondamento: non si versa e non va nel budget. */
const dueCents = (value: number) => {
  const amount = cents(value)
  return amount <= 1 ? 0 : amount
}
const isFixed = (d: { transaction_id: number | null; is_amount_manual: boolean }) => d.transaction_id !== null || d.is_amount_manual
const keyOf = (referenceYear: number, taxType: string, position: number | null) => `${referenceYear}|${taxType}|${position ?? ''}`

/** Riepiloghi in catena dai dati della lettura unica. */
export function chainFromSnapshot(snapshot: TaxSnapshot, currentYear: number, mode: TaxMode): Map<number, YearTax> {
  if (snapshot.parameters.length === 0) return new Map()
  const start = Math.min(...snapshot.parameters.flatMap((p) => [p.activity_start_year, p.year]))
  const end = Math.max(...snapshot.parameters.map((p) => p.year))
  const years = Array.from({ length: end - start + 1 }, (_, i): ChainYear => {
    const year = start + i
    return {
      year,
      parameters: toSummaryParameters(snapshot.parameters.find((p) => p.year === year)),
      incomes: snapshot.incomes.filter((x) => yearOf(x.date) === year).map((x) => ({ date: x.date, amount: Number(x.amount) })),
      forecast: snapshot.forecast.filter((x) => x.year === year).map((x) => ({ month: x.month, amount: Number(x.amount) })),
      closedMonths: snapshot.closed_months.filter((x) => x.year === year).map((x) => x.month),
    }
  })
  return buildTaxChain(years, snapshot.deadlines, snapshot.installments, snapshot.credits, currentYear, mode)
}

/** Acconti dell'anno e saldo dell'anno prima, da pagare nell'anno; ciò che è a rate non si ripete. */
function wantedOf(tax: YearTax, previous: YearTax | undefined, installments: TaxSnapshot['installments']): Wanted[] {
  const covered = (type: string, referenceYear: number) => installments.some((i) => i.tax_type === type && i.reference_year === referenceYear)
  return KINDS.flatMap(({ kind, tax: name }) => {
    const rows: Wanted[] = tax.summary.advances.map((a, i) => ({
      referenceYear: tax.year,
      taxType: `${name}_advance` as const,
      position: i + 1,
      dueDate: a.dueDate,
      cents: i === 0 && covered(`${name}_advance`, tax.year) ? 0 : a[kind].amount === null ? null : dueCents(a[kind].amount),
    }))
    if (!previous) return rows
    const balance = kind === 'inps' ? previous.summary.inpsBalance : previous.summary.substituteTaxBalance
    rows.push({
      referenceYear: previous.year,
      taxType: `${name}_balance` as const,
      position: null,
      dueDate: tax.parameters.firstAdvanceDueDate,
      cents: covered(`${name}_balance`, previous.year) ? 0 : balance === null ? null : dueCents(balance),
    })
    return rows
  })
}

/**
 * Cosa scrivere perché scadenze F24 e budget siano allineati al calcolo.
 * Scadenze: dalle tasse effettive (solo incassato). Righe di budget: dalle tasse previste (incassato più previsioni).
 * Fermi in ogni caso: F24 versati, importi scritti a mano, rate, mesi chiusi, anni senza parametri.
 */
export function planTaxSync(snapshot: TaxSnapshot, currentYear: number): TaxSyncPlan {
  const effective = chainFromSnapshot(snapshot, currentYear, 'effective')
  const planned = chainFromSnapshot(snapshot, currentYear, 'planned')
  const years = [...effective.keys()]
  const closed = new Set(snapshot.closed_months.map((m) => `${m.year}|${m.month}`))
  const isOpen = (date: string) => !closed.has(`${yearOf(date)}|${monthOf(date)}`)
  const singles = snapshot.deadlines.filter((d) => d.installment_id === null)
  const savedFor = (w: Wanted) => singles.filter((d) => keyOf(d.reference_year, d.tax_type, d.advance_position) === keyOf(w.referenceYear, w.taxType, w.position))
  const changes: TaxSyncPlan['changes'] = { create: [], update: [], delete: [] }

  // Scadenze intere.
  const managed = new Set<number>()
  const moved = new Map<number, string>()
  for (const [year, tax] of effective) {
    for (const w of wantedOf(tax, effective.get(year - 1), snapshot.installments)) {
      const saved = savedFor(w)
      for (const d of saved) managed.add(d.id)
      if (w.cents === null) continue
      const manual = saved.filter((d) => d.transaction_id === null && d.is_amount_manual)
      for (const d of manual) {
        // Cambiata la data nei parametri: si sposta anche l'importo scritto a mano, che resta quello.
        if (d.due_date !== w.dueDate && isOpen(d.due_date) && isOpen(w.dueDate) && saved.length === 1) {
          changes.update.push({ id: d.id, due_date: w.dueDate, amount: Number(d.amount) })
          moved.set(d.id, w.dueDate)
        }
      }
      const loose = saved.filter((d) => !isFixed(d))
      const target = saved.some(isFixed) ? 0 : w.cents
      const [keep, ...extra] = loose
      for (const d of extra) if (isOpen(d.due_date)) changes.delete.push(d.id)
      if (keep) {
        if (!isOpen(keep.due_date)) continue
        if (target === 0) changes.delete.push(keep.id)
        else {
          const dueDate = isOpen(w.dueDate) ? w.dueDate : keep.due_date
          if (cents(keep.amount) !== target || keep.due_date !== dueDate) changes.update.push({ id: keep.id, due_date: dueDate, amount: target / 100 })
        }
      } else if (target > 0 && isOpen(w.dueDate)) {
        changes.create.push({ reference_year: w.referenceYear, tax_type: w.taxType, due_date: w.dueDate, amount: target / 100, advance_position: w.position, installment_id: null })
      }
    }
  }

  // Rate: la scadenza segue la rata.
  const byInstallment = new Map(snapshot.deadlines.flatMap((d) => (d.installment_id === null ? [] : [[d.installment_id, d] as const])))
  for (const i of snapshot.installments) {
    if (!effective.has(yearOf(i.due_date)) || !isOpen(i.due_date)) continue
    const d = byInstallment.get(i.id)
    if (!d) changes.create.push({ reference_year: i.reference_year, tax_type: i.tax_type, due_date: i.due_date, amount: Number(i.amount), advance_position: null, installment_id: i.id })
    else if (!isFixed(d) && isOpen(d.due_date) && (cents(d.amount) !== cents(i.amount) || d.due_date !== i.due_date)) {
      changes.update.push({ id: d.id, due_date: i.due_date, amount: Number(i.amount) })
    }
  }

  const entries = ROLES.every((r) => snapshot.roles[r] !== undefined) ? budgetEntries(snapshot, planned, managed, moved, savedFor, isOpen) : null
  const current = snapshot.tax_entries.filter((e) => years.includes(e.year) && !closed.has(`${e.year}|${e.month}`))
  const signature = (rows: readonly TaxEntry[]) => rows.map((e) => `${e.year}|${e.month}|${e.budget_item_id}|${cents(e.amount)}`).sort().join()
  const budgetChanges = entries !== null && signature(entries) !== signature(current)
  return {
    changes,
    years,
    entries: budgetChanges ? entries : null,
    isEmpty: !budgetChanges && changes.create.length + changes.update.length + changes.delete.length === 0,
  }
}

/** Righe `tax` dei mesi aperti, una per voce e mese: tasse previste, tranne dove c'è già un importo deciso (versato, a mano, rate). */
function budgetEntries(
  snapshot: TaxSnapshot,
  planned: ReadonlyMap<number, YearTax>,
  managed: ReadonlySet<number>,
  moved: ReadonlyMap<number, string>,
  savedFor: (w: Wanted) => TaxSnapshot['deadlines'],
  isOpen: (date: string) => boolean,
): TaxEntry[] {
  const parts: PayableDeadline[] = []
  const add = (id: number, taxType: F24TaxType, dueDate: string, amount: number, installmentId: number | null) => parts.push({ id, tax_type: taxType, due_date: dueDate, amount, installment_id: installmentId })

  for (const [year, tax] of planned) {
    for (const w of wantedOf(tax, planned.get(year - 1), snapshot.installments)) {
      const saved = savedFor(w)
      const fixed = w.cents === null ? saved : saved.filter(isFixed)
      if (fixed.length > 0) for (const d of fixed) add(d.id, d.tax_type, moved.get(d.id) ?? d.due_date, Number(d.amount), null)
      else if (w.cents) add(0, w.taxType, w.dueDate, w.cents / 100, null)
    }
  }
  // Scadenze che il calcolo non governa (altri tributi o anni senza parametri): valgono come sono salvate.
  for (const d of snapshot.deadlines) if (d.installment_id === null && !managed.has(d.id)) add(d.id, d.tax_type, d.due_date, Number(d.amount), null)
  const byInstallment = new Map(snapshot.deadlines.flatMap((d) => (d.installment_id === null ? [] : [[d.installment_id, d] as const])))
  for (const i of snapshot.installments) {
    const d = byInstallment.get(i.id)
    const decided = d && isFixed(d) ? d : undefined
    add(d?.id ?? 0, i.tax_type, decided?.due_date ?? i.due_date, Number(decided?.amount ?? i.amount), i.id)
  }

  const interestOf = new Map(snapshot.installments.map((i) => [i.id, { interest: Number(i.interest) }]))
  const items = new Map(ROLES.map((r) => [r, snapshot.roles[r]!]))
  const totals = new Map<string, TaxEntry & { cents: number }>()
  for (const part of taxBudgetParts(parts, interestOf, items)) {
    const year = yearOf(part.due_date)
    if (!planned.has(year) || !isOpen(part.due_date)) continue
    const month = monthOf(part.due_date)
    const key = `${year}|${month}|${part.budgetItemId}`
    const row = totals.get(key) ?? { budget_item_id: part.budgetItemId, year, month, amount: 0, cents: 0 }
    row.cents += cents(part.amount)
    totals.set(key, row)
  }
  return [...totals.values()]
    .filter((r) => r.cents > 0)
    .sort((a, b) => a.year - b.year || a.month - b.month || a.budget_item_id - b.budget_item_id)
    .map((r) => ({ budget_item_id: r.budget_item_id, year: r.year, month: r.month, amount: r.cents / 100 }))
}
