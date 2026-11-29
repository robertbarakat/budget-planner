import { describe, expect, it } from 'vitest'
import { InsightsService } from './insights.service.ts'
import { fakeSupabase } from './test-utils.ts'

describe('InsightsService.listAll', () => {
  it('legge la tabella insights ordinata per mese', async () => {
    const { client, calls } = fakeSupabase({ insights: () => ({ data: [{ month: '2026-10-01' }, { month: '2026-09-01' }], error: null }) })
    const rows = await new InsightsService(() => client).listAll()
    expect(rows).toEqual([{ month: '2026-10-01' }, { month: '2026-09-01' }])
    expect(calls.some((c) => c.method === 'order' && c.args[0] === 'month')).toBe(true)
  })
})
