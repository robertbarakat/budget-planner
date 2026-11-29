import { describe, expect, it } from 'vitest'
import { parseAnalysis } from './analysis-payload.ts'

const good = {
  summary: 'Riepilogo.',
  items: [
    { budget_item_id: 7, title: 'Mutuo', detail: 'Rata fissa.', nature: 'blocked', amount_ytd: 3000, annual_saving: null },
    { budget_item_id: 9, title: 'Ristoranti', detail: 'Più alto.', nature: 'reducible', amount_ytd: 1240, annual_saving: 300 },
  ],
  income_ideas: [{ title: 'Spunto', detail: 'Idea.' }],
  tax_flags: [{ title: 'Acconto', detail: 'Da confermare col commercialista.' }],
}

describe('parseAnalysis', () => {
  it('legge un payload valido', () => {
    expect(parseAnalysis(good)).toEqual({
      summary: 'Riepilogo.',
      items: [
        { budgetItemId: 7, title: 'Mutuo', detail: 'Rata fissa.', nature: 'blocked', amountYtd: 3000, annualSaving: null },
        { budgetItemId: 9, title: 'Ristoranti', detail: 'Più alto.', nature: 'reducible', amountYtd: 1240, annualSaving: 300 },
      ],
      incomeIdeas: [{ title: 'Spunto', detail: 'Idea.' }],
      taxFlags: [{ title: 'Acconto', detail: 'Da confermare col commercialista.' }],
    })
  })

  it('accetta liste vuote', () => {
    const parsed = parseAnalysis({ ...good, items: [], income_ideas: [], tax_flags: [] })
    expect(parsed?.items).toEqual([])
    expect(parsed?.incomeIdeas).toEqual([])
  })

  it.each([
    ['null', null],
    ['array', []],
    ['senza riepilogo', { ...good, summary: '' }],
    ['items non array', { ...good, items: 'x' }],
    ['natura sconosciuta', { ...good, items: [{ ...good.items[0], nature: 'altro' }] }],
    ['vecchio kind', { ...good, items: [{ ...good.items[0], nature: undefined, kind: 'fixed' }] }],
    ['id voce stringa', { ...good, items: [{ ...good.items[0], budget_item_id: '7' }] }],
    ['importo negativo', { ...good, items: [{ ...good.items[0], amount_ytd: -1 }] }],
    ['risparmio stringa', { ...good, items: [{ ...good.items[0], annual_saving: '5' }] }],
    ['spunti mancanti', { ...good, income_ideas: undefined }],
    ['segnalazione senza dettaglio', { ...good, tax_flags: [{ title: 'x' }] }],
  ])('rifiuta: %s', (_name, payload) => {
    expect(parseAnalysis(payload)).toBeNull()
  })
})
