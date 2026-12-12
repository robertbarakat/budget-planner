import { describe, expect, it } from 'vitest'
import { buildBudgetSheet, buildCashFlowSheet, buildExportTables, buildTransactionsSheet, type ExportInput } from './export-tables.ts'

const input: ExportInput = {
  year: 2026,
  areas: [
    { id: 1, name: 'Lavoro', archived: false, sortOrder: 1 },
    { id: 2, name: 'Casa', archived: false, sortOrder: 2 },
  ],
  budgetItems: [
    { id: 10, macroAreaId: 1, name: 'Fatture', kind: 'income', archived: false, sortOrder: 1 },
    { id: 20, macroAreaId: 2, name: 'Affitto', kind: 'expense', archived: false, sortOrder: 1 },
  ],
  entries: [
    { budgetItemId: 10, year: 2026, month: 1, amount: 500 },
    { budgetItemId: 20, year: 2026, month: 1, amount: 200 },
    { budgetItemId: 10, year: 2026, month: 2, amount: 300 },
    { budgetItemId: 20, year: 2026, month: 2, amount: 100 },
    { budgetItemId: 10, year: 2025, month: 12, amount: 9999 },
  ],
  transactions: [
    { id: 3, type: 'expense', budgetItemId: 20, categoryId: 7, transactionDate: '2026-01-20', amount: 250, accountId: 1, destinationAccountId: null, comment: 'Gennaio', tag: 'casa' },
    { id: 2, type: 'income', budgetItemId: 10, categoryId: null, transactionDate: '2026-01-15', amount: 450, accountId: 1, destinationAccountId: null, comment: null, tag: null },
    { id: 4, type: 'transfer', budgetItemId: null, categoryId: null, transactionDate: '2026-01-21', amount: 700, accountId: 1, destinationAccountId: 2, comment: null, tag: null },
    { id: 5, type: 'income', budgetItemId: 10, categoryId: null, transactionDate: '2025-12-31', amount: 1, accountId: 1, destinationAccountId: null, comment: null, tag: null },
  ],
  closedMonths: [{ year: 2026, month: 1 }],
  openingBalance: 1000,
  categories: [{ id: 7, name: 'Canone' }],
  accounts: [
    { id: 1, name: 'Bancoposta' },
    { id: 2, name: 'Cash' },
  ],
}

describe('buildBudgetSheet', () => {
  const { title, rows } = buildBudgetSheet(input)

  it('ha intestazione, voci per macro-area, totali di area e totale finale', () => {
    expect(title).toBe('Budget annuo')
    expect(rows[0]).toEqual(['Macro-area', 'Voce', 'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre', 'Totale'])
    expect(rows.map((r) => [r[0], r[1]])).toEqual([
      ['Macro-area', 'Voce'],
      ['Lavoro', 'Fatture'],
      ['Lavoro', 'Totale'],
      ['Casa', 'Affitto'],
      ['Casa', 'Totale'],
      ['Totale', null],
    ])
    expect(rows.every((r) => r.length === 15)).toBe(true)
  })

  it('gennaio (chiuso) è il reale, febbraio (aperto) il previsto; spese negative', () => {
    expect(rows[1]!.slice(2, 4)).toEqual([450, 300])
    expect(rows[3]!.slice(2, 4)).toEqual([-250, -100])
    expect(rows[1]![14]).toBe(750)
    expect(rows[5]!.slice(2, 4)).toEqual([200, 200])
    expect(rows[5]![14]).toBe(400)
  })
})

describe('buildCashFlowSheet', () => {
  const { title, rows } = buildCashFlowSheet(input)

  it('ha 12 mesi più il totale anno', () => {
    expect(title).toBe('Flusso di cassa')
    expect(rows[0]).toEqual(['Mese', 'Entrate', 'Uscite', 'Flusso', 'Saldo a fine mese', 'Stato'])
    expect(rows).toHaveLength(14)
    expect(rows[1]).toEqual(['Gennaio', 450, -250, 200, 1200, 'Chiuso'])
    expect(rows[2]).toEqual(['Febbraio', 300, -100, 200, 1400, 'Previsto'])
    expect(rows[12]).toEqual(['Dicembre', 0, 0, 0, 1400, 'Previsto'])
    expect(rows[13]).toEqual(['Totale anno', 750, -350, 400, 1400, null])
  })
})

describe('buildTransactionsSheet', () => {
  const { title, rows } = buildTransactionsSheet(input)

  it('elenca i soli movimenti dell\'anno in ordine di data, con segno e nomi', () => {
    expect(title).toBe('Movimenti')
    expect(rows[0]).toEqual(['Data', 'Tipo', 'Conto', 'Conto di destinazione', 'Macro-area', 'Voce', 'Categoria', 'Importo', 'Commento', 'Tag'])
    expect(rows.slice(1)).toEqual([
      ['2026-01-15', 'Entrata', 'Bancoposta', null, 'Lavoro', 'Fatture', null, 450, null, null],
      ['2026-01-20', 'Spesa', 'Bancoposta', null, 'Casa', 'Affitto', 'Canone', -250, 'Gennaio', 'casa'],
      ['2026-01-21', 'Trasferimento', 'Bancoposta', 'Cash', null, null, null, 700, null, null],
    ])
  })

  it('taglia i testi oltre il limite del server', () => {
    const long = { ...input, transactions: [{ ...input.transactions[1]!, comment: 'x'.repeat(1500) }] }
    expect((buildTransactionsSheet(long).rows[1]![8] as string).length).toBe(1000)
  })
})

describe('buildExportTables', () => {
  it('restituisce le tre schede nell\'ordine atteso, con soli numeri finiti o testo nelle celle', () => {
    const sheets = buildExportTables(input)
    expect(sheets.map((s) => s.title)).toEqual(['Budget annuo', 'Flusso di cassa', 'Movimenti'])
    for (const cell of sheets.flatMap((s) => s.rows.flat())) {
      expect(cell === null || typeof cell === 'string' || (typeof cell === 'number' && Number.isFinite(cell))).toBe(true)
    }
  })
})
