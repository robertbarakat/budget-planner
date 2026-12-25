import type { F24TaxType } from './f24-calendar.ts'

/** A capital line of a rescheduled debt: one tax and year, paid in equal capital shares. */
export interface InstallmentLineInput {
  taxType: F24TaxType
  referenceYear: number
  /** Capital paid in each instalment (cents). */
  quotaCents: number
  /** Last instalment in which the line is paid; `null` = until the end. Afterwards no capital and no interest. */
  lastNumber: number | null
}

export interface InstallmentScheduleRow {
  number: number
  dueDate: string
  taxType: F24TaxType
  referenceYear: number
  principalCents: number
  interestCents: number
}

/** Interest in basis points of the quota (1 bp = 0.01%) for an instalment: 0 for the 1st, 0.18% for the 2nd, +0.33 points per instalment. */
export function installmentInterestBasisPoints(number: number): number {
  if (!Number.isInteger(number) || number < 1) throw new RangeError(`Invalid instalment number: ${number}`)
  return number === 1 ? 0 : 18 + 33 * (number - 2)
}

/** `YYYY-MM-DD` plus whole months, clamped to the last day of the month (31 Jan + 1 = 28/29 Feb). */
export function addMonthsIso(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number]
  const index = year * 12 + (month - 1) + months
  const y = Math.floor(index / 12)
  const m = (index % 12) + 1
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** Default due date of an F24 instalment: the first on the F24 date, then the 16th of each following month (20th in August). */
export function installmentDueDate(firstDueDate: string, number: number): string {
  if (number === 1) return firstDueDate
  const month = addMonthsIso(`${firstDueDate.slice(0, 7)}-01`, number - 1).slice(0, 7)
  return `${month}-${month.endsWith('-08') ? '20' : '16'}`
}

/**
 * The instalment schedule: one row per instalment and line, with capital and interest (rounded to the cent, line by line).
 * Instalments are monthly from `firstDueDate`.
 */
export function buildInstallmentSchedule(input: {
  lines: readonly InstallmentLineInput[]
  count: number
  firstDueDate: string
}): InstallmentScheduleRow[] {
  if (!Number.isInteger(input.count) || input.count < 1) throw new RangeError(`Invalid instalment count: ${input.count}`)
  const rows: InstallmentScheduleRow[] = []
  for (let number = 1; number <= input.count; number += 1) {
    const dueDate = addMonthsIso(input.firstDueDate, number - 1)
    for (const line of input.lines) {
      if (!Number.isSafeInteger(line.quotaCents) || line.quotaCents <= 0) throw new RangeError(`Invalid quota: ${line.quotaCents}`)
      if (line.lastNumber !== null && number > line.lastNumber) continue
      rows.push({
        number,
        dueDate,
        taxType: line.taxType,
        referenceYear: line.referenceYear,
        principalCents: line.quotaCents,
        interestCents: Math.round((line.quotaCents * installmentInterestBasisPoints(number)) / 10000),
      })
    }
  }
  return rows
}

/** A debt split in instalments from its whole amount (the F24 "Rateizza"). */
export interface SplitLineInput {
  taxType: F24TaxType
  referenceYear: number
  /** Whole capital of the line (cents): the capital shares always sum to it. */
  totalCents: number
  /** Shares already paid, by instalment number: they never change. */
  paidCents?: ReadonlyMap<number, number>
  /** Shares written by hand, by instalment number; the last unpaid instalment always takes what is left. */
  fixedCents?: ReadonlyMap<number, number>
}

export interface SplitRow {
  number: number
  taxType: F24TaxType
  referenceYear: number
  principalCents: number
  interestCents: number
}

/**
 * Splits every line in `count` instalments. Unpaid shares are equal, rounded down to the cent, and the last one takes the
 * difference, so the capital always sums to the line total. Interest: same formula as `buildInstallmentSchedule`.
 * Paid and empty shares are not returned.
 *
 * @throws RangeError if the capital fixed by hand exceeds what is left, or the lines leave no unpaid instalment.
 */
export function splitInstallments(input: { lines: readonly SplitLineInput[]; count: number }): SplitRow[] {
  const { count } = input
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`Invalid instalment count: ${count}`)
  const lines = input.lines.map((line) => {
    if (!Number.isSafeInteger(line.totalCents) || line.totalCents <= 0) throw new RangeError(`Invalid total: ${line.totalCents}`)
    const paid = line.paidCents ?? new Map<number, number>()
    const numbers = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !paid.has(n))
    const open = line.totalCents - [...paid.values()].reduce((s, c) => s + c, 0)
    if (open < 0 || (open > 0 && numbers.length === 0)) throw new RangeError('No unpaid instalment left for the remaining capital')
    return { ...line, numbers, open, left: open }
  })
  const rows: SplitRow[] = []
  for (let number = 1; number <= count; number += 1) {
    for (const line of lines) {
      if (!line.numbers.includes(number)) continue
      const share = number === line.numbers.at(-1) ? line.left : (line.fixedCents?.get(number) ?? Math.floor(line.open / line.numbers.length))
      line.left -= share
      if (share < 0 || line.left < 0) throw new RangeError('The instalments exceed the amount to split')
      if (share === 0) continue
      rows.push({
        number,
        taxType: line.taxType,
        referenceYear: line.referenceYear,
        principalCents: share,
        interestCents: Math.round((share * installmentInterestBasisPoints(number)) / 10000),
      })
    }
  }
  return rows
}
