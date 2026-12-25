import { describe, expect, it } from 'vitest'
import { installmentDueDate, splitInstallments } from './installment-schedule.ts'

const line = (totalCents: number, paidCents?: ReadonlyMap<number, number>) => ({ taxType: 'inps_advance' as const, referenceYear: 2027, totalCents, paidCents })
const other = (totalCents: number) => ({ taxType: 'inps_balance' as const, referenceYear: 2026, totalCents })
const sum = (rows: readonly { principalCents: number }[]) => rows.reduce((s, r) => s + r.principalCents, 0)

describe('splitInstallments', () => {
  it('5.218,76 in 7 rate: parti uguali, l\'ultima assorbe i centesimi, somma identica', () => {
    const rows = splitInstallments({ lines: [line(521876)], count: 7 })
    expect(rows.map((r) => r.principalCents)).toEqual([74553, 74553, 74553, 74553, 74553, 74553, 74558])
    expect(sum(rows)).toBe(521876)
  })
  it('interessi: 0 sulla prima, 0,18% sulla seconda, poi +0,33 punti', () => {
    const rows = splitInstallments({ lines: [line(400000)], count: 4 })
    expect(rows.map((r) => r.interestCents)).toEqual([0, 180, 510, 840])
  })
  it('capitale scritto a mano su un tributo: l\'altro non cambia e l\'ultima rata pareggia ogni riga', () => {
    const rows = splitInstallments({ lines: [{ ...line(100001), fixedCents: new Map([[1, 20000]]) }, other(50000)], count: 3 })
    expect(rows.filter((r) => r.taxType === 'inps_advance').map((r) => r.principalCents)).toEqual([20000, 33333, 46668])
    expect(rows.filter((r) => r.taxType === 'inps_balance').map((r) => r.principalCents)).toEqual([16666, 16666, 16668])
  })
  it('importi a mano oltre il totale: errore', () => {
    expect(() => splitInstallments({ lines: [{ ...line(1000), fixedCents: new Map([[1, 1001]]) }], count: 2 })).toThrow(RangeError)
  })
  it('rate versate ferme: si divide solo quello che resta', () => {
    const rows = splitInstallments({ lines: [line(1000, new Map([[1, 400]]))], count: 4 })
    expect(rows.map((r) => [r.number, r.principalCents])).toEqual([[2, 200], [3, 200], [4, 200]])
    expect(() => splitInstallments({ lines: [line(1000, new Map([[1, 400]]))], count: 1 })).toThrow(RangeError)
  })
  it('importo più piccolo del numero di rate: niente righe a zero', () => {
    expect(splitInstallments({ lines: [line(2)], count: 7 }).map((r) => [r.number, r.principalCents])).toEqual([[7, 2]])
  })
})

describe('installmentDueDate', () => {
  it('prima rata alla data dell\'F24, poi il 16 del mese (20 ad agosto), anche a cavallo d\'anno', () => {
    expect([1, 2, 3, 4, 7, 8].map((n) => installmentDueDate('2027-06-30', n))).toEqual(['2027-06-30', '2027-07-16', '2027-08-20', '2027-09-16', '2027-12-16', '2028-01-16'])
  })
})
