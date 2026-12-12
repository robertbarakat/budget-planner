import { eurosToCents } from 'budget-planner-shared'
import { buildCashFlow } from './cash-flow.ts'
import type { BudgetItemInput, EntryInput, MacroAreaInput, TransactionInput } from './macro-areas.ts'
import { buildMatrix } from './matrix.ts'
import { monthOptions } from './months.ts'

/** Cella di una tabella da esportare: testo, numero (euro) o vuota. */
export type ExportCell = string | number | null

/** Nomi delle schede: devono coincidere con quelli accettati da `/api/export`. */
export const EXPORT_TITLES = ['Budget annuo', 'Flusso di cassa', 'Movimenti'] as const
export type ExportTitle = (typeof EXPORT_TITLES)[number]

export interface ExportSheet {
  title: ExportTitle
  rows: ExportCell[][]
}

export interface ExportTransaction extends TransactionInput {
  id: number
  accountId: number
  destinationAccountId: number | null
  comment: string | null
  tag: string | null
}

export interface ExportInput {
  year: number
  areas: readonly MacroAreaInput[]
  budgetItems: readonly BudgetItemInput[]
  entries: readonly EntryInput[]
  transactions: readonly ExportTransaction[]
  closedMonths: readonly { year: number; month: number }[]
  /** Somma dei saldi iniziali di tutti i conti per l'anno, in euro. */
  openingBalance: number
  categories: readonly { id: number; name: string }[]
  accounts: readonly { id: number; name: string }[]
}

// Limite di testo di una cella accettato dal server.
const MAX_CELL_CHARS = 1000

const MONTH_LABELS = monthOptions().map((m) => m.label)
const TYPE_LABELS: Record<TransactionInput['type'], string> = { expense: 'Spesa', income: 'Entrata', transfer: 'Trasferimento' }

const text = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined || value === '') return null
  return value.length > MAX_CELL_CHARS ? value.slice(0, MAX_CELL_CHARS) : value
}

/** Somma in centesimi e torna in euro: niente errori di virgola mobile nei totali. */
const sumEuros = (values: readonly number[]): number => values.reduce((total, v) => total + Math.round(v * 100), 0) / 100

/**
 * Budget annuo: macro-area con le sue voci × 12 mesi, totale per macro-area e totale finale.
 * Il valore di ogni mese è quello mostrato dall'app (reale se il mese è chiuso, previsto altrimenti).
 */
export function buildBudgetSheet(input: ExportInput): ExportSheet {
  const matrix = buildMatrix(input.year, input.areas, input.budgetItems, input.entries, input.transactions, input.closedMonths)
  const rows: ExportCell[][] = [['Macro-area', 'Voce', ...MONTH_LABELS, 'Totale']]
  for (const group of matrix.groups) {
    for (const item of group.items) {
      rows.push([group.name, item.name, ...item.months.map((m) => m.shown), item.year.shown])
    }
    rows.push([group.name, 'Totale', ...group.months.map((m) => m.shown), group.year.shown])
  }
  rows.push(['Totale', null, ...matrix.months.map((m) => m.shown), matrix.total.shown])
  return { title: 'Budget annuo', rows }
}

/** Flusso di cassa: una riga per mese con entrate, uscite, flusso, saldo a fine mese e stato; poi il totale dell'anno. */
export function buildCashFlowSheet(input: ExportInput): ExportSheet {
  const flow = buildCashFlow(
    input.year,
    input.openingBalance,
    input.budgetItems.map((i) => ({ id: i.id, name: i.name, kind: i.kind, archived: i.archived })),
    input.entries,
    input.transactions,
    input.closedMonths,
  )
  const rows: ExportCell[][] = [['Mese', 'Entrate', 'Uscite', 'Flusso', 'Saldo a fine mese', 'Stato']]
  for (const month of flow.months) {
    rows.push([MONTH_LABELS[month.month - 1] ?? String(month.month), month.income, month.expenses, month.flow, month.endBalance, month.isClosed ? 'Chiuso' : 'Previsto'])
  }
  rows.push([
    'Totale anno',
    sumEuros(flow.months.map((m) => m.income)),
    sumEuros(flow.months.map((m) => m.expenses)),
    sumEuros(flow.months.map((m) => m.flow)),
    flow.closingBalance,
    null,
  ])
  return { title: 'Flusso di cassa', rows }
}

/** Movimenti dell'anno in ordine di data: spesa negativa, entrata e trasferimento positivi. */
export function buildTransactionsSheet(input: ExportInput): ExportSheet {
  const accountName = new Map(input.accounts.map((a) => [a.id, a.name]))
  const categoryName = new Map(input.categories.map((c) => [c.id, c.name]))
  const itemById = new Map(input.budgetItems.map((i) => [i.id, i]))
  const areaName = new Map(input.areas.map((a) => [a.id, a.name]))
  const inYear = input.transactions.filter((t) => Number(t.transactionDate.slice(0, 4)) === input.year)
  const sorted = [...inYear].sort((a, b) => (a.transactionDate < b.transactionDate ? -1 : a.transactionDate > b.transactionDate ? 1 : a.id - b.id))
  const rows: ExportCell[][] = [['Data', 'Tipo', 'Conto', 'Conto di destinazione', 'Macro-area', 'Voce', 'Categoria', 'Importo', 'Commento', 'Tag']]
  for (const t of sorted) {
    const item = t.budgetItemId === null ? undefined : itemById.get(t.budgetItemId)
    const cents = eurosToCents(t.amount)
    rows.push([
      t.transactionDate,
      TYPE_LABELS[t.type],
      text(accountName.get(t.accountId)),
      t.destinationAccountId === null ? null : text(accountName.get(t.destinationAccountId)),
      item ? text(areaName.get(item.macroAreaId)) : null,
      text(item?.name),
      t.categoryId === null ? null : text(categoryName.get(t.categoryId)),
      (t.type === 'expense' ? -cents : cents) / 100,
      text(t.comment),
      text(t.tag),
    ])
  }
  return { title: 'Movimenti', rows }
}

/** Le tre schede dell'export, nell'ordine in cui compaiono nel foglio. */
export function buildExportTables(input: ExportInput): ExportSheet[] {
  return [buildBudgetSheet(input), buildCashFlowSheet(input), buildTransactionsSheet(input)]
}
