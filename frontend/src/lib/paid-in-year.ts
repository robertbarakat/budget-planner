import { eurosToCents } from 'budget-planner-shared'
import type { ChainDeadline, ChainInstallment } from './tax-chain.ts'

/** Versato davvero nell'anno per un tributo (saldo dell'anno prima + acconti): solo scadenze e rate con il movimento collegato. */
export function paidInYear(deadlines: readonly ChainDeadline[], installments: readonly ChainInstallment[], year: number, tax: 'substitute_tax' | 'inps'): number {
  const paid = deadlines.filter((d) => d.transaction_id !== null)
  const paidRates = new Set(paid.map((d) => d.installment_id))
  const counts = (type: string, dueDate: string, referenceYear: number) =>
    (type === `${tax}_balance` && Number(dueDate.slice(0, 4)) === year) || (type === `${tax}_advance` && referenceYear === year)
  const amounts = [
    ...installments.filter((i) => paidRates.has(i.id ?? -1) && counts(i.tax_type, i.due_date, i.reference_year)).map((i) => i.principal),
    ...paid.filter((d) => d.installment_id === null && counts(d.tax_type, d.due_date, d.reference_year)).map((d) => d.amount),
  ]
  return amounts.reduce((sum, amount) => sum + eurosToCents(Number(amount)), 0) / 100
}
