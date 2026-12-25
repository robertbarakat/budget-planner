import { describe, expect, it } from 'vitest'
import { RevenueService } from './revenue.service.ts'
import { BudgetService } from './budget.service.ts'
import { fakeSupabase } from './test-utils.ts'

const input = { date: '2027-01-28', accountId: 3, categoryId: 4, items: [{ forecastId: 1, amount: 5880, comment: 'a' }, { forecastId: 2, amount: 4480, comment: null }] }

describe('RevenueService', () => {
  it('incassa con la sola funzione SQL', async () => {
    const { client, calls } = fakeSupabase({ data: [9, 10], error: null })
    await new RevenueService(() => client).collect(input)
    const items = [{ id: 1, amount: 5880, comment: 'a' }, { id: 2, amount: 4480, comment: null }]
    expect(calls).toEqual([{ method: 'rpc', args: ['collect_revenue', { p_date: '2027-01-28', p_account: 3, p_category: 4, p_items: items }] }])
  })

  it('mostra il messaggio del database quando è una regola nostra', async () => {
    const { client } = fakeSupabase({ data: null, error: { code: '22023', message: 'Previsioni non valide o già incassate' } })
    await expect(new RevenueService(() => client).collect(input)).rejects.toMatchObject({
      kind: 'invalid',
      message: 'Previsioni non valide o già incassate.',
    })
  })

  it('per gli altri errori resta il messaggio generico', async () => {
    const { client } = fakeSupabase({ data: null, error: { code: '23503', message: 'violates foreign key' } })
    await expect(new RevenueService(() => client).link(1, 2)).rejects.toMatchObject({ kind: 'in_use' })
  })

  it('la nuova previsione usa la chiave della finestra: ripetere l\'invio non ne crea due', async () => {
    const { client, calls } = fakeSupabase({ data: {}, error: null })
    const values = { budget_item_id: 1, work_year: 2027, work_month: 1, collection_year: 2027, collection_month: 2, days: 3, daily_rate: 100, request_id: 'k' }
    await new RevenueService(() => client).addForecast(values)
    expect(calls.map((c) => [c.method, ...c.args]).slice(0, 2)).toEqual([
      ['from', 'revenue_forecasts'],
      ['upsert', values, { onConflict: 'request_id' }],
    ])
  })

  it('toglie l\'aggancio per movimento', async () => {
    const { client, calls } = fakeSupabase({ data: null, error: null })
    await new RevenueService(() => client).unlinkTransaction(7)
    expect(calls.map((c) => [c.method, ...c.args])).toEqual([
      ['from', 'revenue_forecasts'],
      ['update', { transaction_id: null }],
      ['eq', 'transaction_id', 7],
    ])
  })

  it('chiude il mese e sposta in una sola chiamata', async () => {
    const { client, calls } = fakeSupabase({ data: null, error: null })
    await new BudgetService(() => client).closeMonthAndMove(2026, 12, [{ id: 1, year: 2027, month: 1 }])
    expect(calls).toEqual([
      { method: 'rpc', args: ['close_month_and_move', { p_year: 2026, p_month: 12, p_moves: [{ id: 1, year: 2027, month: 1 }] }] },
    ])
  })
})
