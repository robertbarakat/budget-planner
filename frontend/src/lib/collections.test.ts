import { describe, expect, it } from 'vitest'
import {
  clientItems,
  collectionComment,
  emailWarning,
  forecastAmount,
  openMonths,
  sortByCollection,
  suggestForecast,
  sumIncome,
  taxCodeWarning,
  totalAmount,
  vatNumberWarning,
} from './collections.ts'

const f = (id: number, work: [number, number], collection: [number, number], days: number, rate = 280) => ({
  id,
  work_year: work[0],
  work_month: work[1],
  collection_year: collection[0],
  collection_month: collection[1],
  days,
  daily_rate: rate,
})
const oct = f(1, [2026, 10], [2026, 12], 22)
const nov = f(2, [2026, 11], [2026, 12], 21)
const dec = f(3, [2026, 12], [2027, 2], 16)

describe('importi', () => {
  it('giorni per tariffa, al centesimo', () => {
    expect(forecastAmount(oct)).toBe(6160)
    expect(forecastAmount({ days: 17.5, daily_rate: 280.33 })).toBe(4905.78)
    expect(totalAmount([nov, dec])).toBe(10360)
    expect(totalAmount([])).toBe(0)
  })
  it('entrate nette: il rimborso si sottrae, i trasferimenti non contano', () => {
    expect(sumIncome([{ type: 'income', amount: 0.1 }, { type: 'income', amount: 0.2 }, { type: 'expense', amount: 0.05 }, { type: 'transfer', amount: 9 }])).toBe(0.25)
  })
})

describe('mesi', () => {
  it('salta i mesi chiusi e passa l\'anno', () => {
    expect(openMonths({ year: 2026, month: 12 }, [{ year: 2027, month: 1 }], 2)).toEqual([
      { year: 2026, month: 12 },
      { year: 2027, month: 2 },
    ])
  })
  it('ordina per incasso e poi per lavoro', () => {
    expect(sortByCollection([dec, nov, oct]).map((x) => x.id)).toEqual([1, 2, 3])
  })
})

describe('commento e proposta di aggancio', () => {
  it('un commento per previsione, col mese lavorato', () => expect(collectionComment(oct)).toBe('Incasso di ottobre 2026'))
  it('propone quella con lo stesso importo', () => expect(suggestForecast([oct, nov, dec], 5880)).toBe(2))
  it('due previsioni pagate insieme: non sceglie', () => expect(suggestForecast([oct, nov, dec], 10360)).toBeNull())
})

describe('clienti', () => {
  it('solo voci di entrata dei gruppi professionali', () => {
    const items = [
      { id: 1, macro_area_id: 1, kind: 'income', sort_order: 1 },
      { id: 2, macro_area_id: 1, kind: 'expense', sort_order: 0 },
      { id: 3, macro_area_id: 2, kind: 'income', sort_order: 0 },
      { id: 4, macro_area_id: 1, kind: 'income', sort_order: 0 },
    ] as never
    expect(clientItems([{ id: 1, is_professional: true }, { id: 2, is_professional: false }], items).map((i) => i.id)).toEqual([4, 1])
  })
})

describe('avvisi di formato', () => {
  it('non avvisa sui valori giusti o vuoti', () => {
    expect([vatNumberWarning(''), vatNumberWarning('IT 01234567890'), taxCodeWarning('rssmra80a01h501u'), taxCodeWarning('01234567890'), emailWarning('a@b.it')]).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
  it('avvisa su quelli sbagliati', () => {
    expect(vatNumberWarning('123')).toMatch('11 cifre')
    expect(taxCodeWarning('ABC')).toMatch('16 caratteri')
    expect(emailWarning('a@b')).toMatch('incompleto')
  })
})
