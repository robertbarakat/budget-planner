import { describe, expect, it } from 'vitest'
import { AppError } from './api-error.ts'
import { fakeSupabase, type RecordedCall } from './test-utils.ts'
import { TaxService } from './tax.service.ts'

function filters(queryCalls: RecordedCall[]): Record<string, unknown> {
  return (queryCalls.find((c) => c.method === 'match')?.args[0] as Record<string, unknown> | undefined) ?? {}
}

const values = {
  profitability_coefficient: 67,
  inps_rate: 26.07,
  substitute_tax_rate: 15,
  activity_start_year: 2025,
}

describe('TaxService parametri e scadenze', () => {
  it('getParametersForYear restituisce null se l\'anno non ha parametri', async () => {
    const { client } = fakeSupabase({ tax_parameters: { data: [], error: null } })
    await expect(new TaxService(() => client).getParametersForYear(2027)).resolves.toBeNull()
  })

  it('saveParametersForYear crea l\'anno se manca e lo aggiorna se esiste', async () => {
    const empty = fakeSupabase({ tax_parameters: { data: [], error: null } })
    await new TaxService(() => empty.client).saveParametersForYear(2026, values)
    expect(empty.calls.find((c) => c.method === 'insert')?.args[0]).toEqual({ ...values, year: 2026 })

    const present = fakeSupabase({
      tax_parameters: (q) => ({
        data: 'year' in filters(q) ? [{ id: 2, year: 2026, ...values }] : [],
        error: null,
      }),
    })
    await new TaxService(() => present.client).saveParametersForYear(2026, values)
    expect(present.calls.find((c) => c.method === 'update')?.args[0]).toEqual(values)
  })

  it('listDeadlinesDueInYear usa l\'intervallo dell\'anno solare ordinato per data', async () => {
    const { client, calls } = fakeSupabase({ data: [], error: null })
    await new TaxService(() => client).listDeadlinesDueInYear(2026)
    expect(calls.find((c) => c.method === 'gte')?.args).toEqual(['due_date', '2026-01-01'])
    expect(calls.find((c) => c.method === 'lte')?.args).toEqual(['due_date', '2026-12-31'])
    expect(calls.filter((c) => c.method === 'order').map((c) => c.args[0])).toEqual(['due_date', 'id'])
  })

  it('listInstallments ordina le rate per numero; linkDeadlineToTransaction scrive transaction_id', async () => {
    const { client, calls } = fakeSupabase({ data: [], error: null })
    const service = new TaxService(() => client)
    await service.listInstallments(5)
    expect(calls.find((c) => c.method === 'match')?.args[0]).toEqual({ plan_id: 5 })
    expect(calls.find((c) => c.method === 'order')?.args[0]).toBe('number')

    const linked = fakeSupabase({ data: { id: 1 }, error: null })
    await new TaxService(() => linked.client).linkDeadlineToTransaction(1, 77)
    expect(linked.calls.find((c) => c.method === 'update')?.args[0]).toEqual({ transaction_id: 77 })
  })
})

describe('TaxService.linkDeadlineToTransaction', () => {
  it('un movimento già collegato a un\'altra scadenza dà un errore chiaro', async () => {
    const { client } = fakeSupabase({ data: null, error: { code: '23505', message: 'duplicate key value' } })
    const failure = await new TaxService(() => client).linkDeadlineToTransaction(1, 5).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(AppError)
    expect((failure as AppError).message).toBe('Questo movimento è già collegato a un\'altra scadenza.')
  })
})

describe('TaxService: scritture in una sola transazione', () => {
  it('Pago, Rateizza, Annulla e ricalcolo fanno una sola chiamata ciascuno', async () => {
    const { client, calls } = fakeSupabase({ data: 3, error: null })
    const service = new TaxService(() => client)
    await service.payF24({ deadlineIds: [1, 2], date: '2027-06-30', accountId: 5, comment: 'F24', movements: [{ deadlineId: 1, budgetItemId: 7, categoryId: 8, amount: 10 }] })
    await service.saveInstallmentPlan({
      planId: null, description: 'Piano',
      lines: [{ taxType: 'inps_balance', referenceYear: 2026, quota: 5, lastNumber: null, total: 10 }],
      rows: [{ number: 1, dueDate: '2027-06-30', taxType: 'inps_balance', referenceYear: 2026, principal: 10, interest: 0 }],
    })
    await service.cancelInstallmentPlan(4)
    await service.syncTaxes('v', { changes: { create: [], update: [], delete: [9] }, years: [2027], entries: null, isEmpty: false })
    const rpc = calls.filter((c) => c.method === 'rpc')
    expect(rpc.map((c) => c.args[0])).toEqual(['pay_f24', 'save_installment_plan', 'cancel_installment_plan', 'sync_taxes'])
    expect(rpc[0]!.args[1]).toEqual({ p_deadline_ids: [1, 2], p_date: '2027-06-30', p_account_id: 5, p_comment: 'F24', p_movements: [{ deadline_id: 1, budget_item_id: 7, category_id: 8, amount: 10 }] })
    expect(rpc[1]!.args[1]).toMatchObject({ p_plan_id: null, p_lines: [{ total_amount: 10, quota: 5 }], p_rows: [{ due_date: '2027-06-30', principal: 10 }] })
    expect(rpc[3]!.args[1]).toEqual({ p_version: 'v', p_changes: { create: [], update: [], delete: [9] }, p_years: [2027], p_entries: null })
  })

  it('il rifiuto del database arriva con il suo messaggio', async () => {
    const { client } = fakeSupabase({ data: null, error: { code: '22023', message: 'Questo F24 risulta già versato' } })
    await expect(new TaxService(() => client).payF24({ deadlineIds: [1], date: '2027-06-30', accountId: 1, comment: '', movements: [] })).rejects.toMatchObject({ message: 'Questo F24 risulta già versato.' })
  })
})
