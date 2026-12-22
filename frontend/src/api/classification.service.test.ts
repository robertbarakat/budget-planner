import { describe, expect, it } from 'vitest'
import { ClassificationService } from './classification.service.ts'
import { fakeSupabase } from './test-utils.ts'

const category = { id: 5, budget_item_id: 9, name: 'Pizza', sort_order: 0, archived: false, created_at: '2026-01-01' }

describe('ClassificationService.moveCategoryToBudgetItem', () => {
  it('fa tutto con la sola funzione SQL', async () => {
    const { client, calls } = fakeSupabase({ data: null, error: null })
    await new ClassificationService(() => client).moveCategoryToBudgetItem(5, 9)
    expect(calls).toEqual([{ method: 'rpc', args: ['move_category', { p_category_id: 5, p_budget_item_id: 9 }] }])
  })

  it('trasforma un errore del database in AppError', async () => {
    const { client } = fakeSupabase({ data: null, error: { code: '23503', message: 'x' } })
    await expect(new ClassificationService(() => client).moveCategoryToBudgetItem(5, 999)).rejects.toMatchObject({ kind: 'in_use' })
  })

  it('archive, unarchive e reorder aggiornano le colonne giuste', async () => {
    const { client, calls } = fakeSupabase({ data: category, error: null })
    const service = new ClassificationService(() => client)
    await service.categories.archive(5)
    await service.categories.unarchive(5)
    await service.categories.reorder(5, 3)
    expect(calls.filter((c) => c.method === 'update').map((c) => c.args[0])).toEqual([
      { archived: true },
      { archived: false },
      { sort_order: 3 },
    ])
  })
})
