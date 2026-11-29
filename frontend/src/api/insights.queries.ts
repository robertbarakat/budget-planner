import { useQuery } from '@tanstack/react-query'
import { insightsService } from './insights.service.ts'
import { queryKeys } from './query-keys.ts'

/** Analisi IA salvate, una per mese analizzato. */
export function useInsights() {
  return useQuery({ queryKey: queryKeys.insights.list, queryFn: () => insightsService.listAll() })
}
