import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createCrudHooks, invalidateAll } from './crud-hooks.ts'
import { queryKeys } from './query-keys.ts'
import { revenueService, type CollectInput, type NewClientInput } from './revenue.service.ts'
import type { InsertOf, UpdateOf } from './base-service.ts'

// Le previsioni generano righe di budget (lo fa il DB): ogni scrittura invalida ricavi e budget.
const invalidate = [queryKeys.revenue.all, queryKeys.budget.all] as const
const forecasts = createCrudHooks({ service: revenueService.forecasts, key: queryKeys.revenue.forecasts, invalidate })
export const useRevenueForecasts = forecasts.useList
export const useDeleteRevenueForecast = forecasts.useRemove

/** Le previsioni ancora da incassare; `enabled: false` per non leggerle finché non servono. */
export function useOpenForecasts(enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.revenue.forecasts, 'open'],
    queryFn: async () => (await revenueService.forecasts.list({ orderBy: [{ column: 'id' }] })).filter((f) => f.transaction_id == null && f.lost_at == null),
    enabled,
  })
}

export function useClients() {
  return useQuery({ queryKey: queryKeys.revenue.clients, queryFn: () => revenueService.listClients() })
}

function useRevenueMutation<V, R>(mutationFn: (values: V) => Promise<R>, roots: readonly (readonly string[])[] = invalidate) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn, onSuccess: () => invalidateAll(queryClient, roots) })
}

export const useCreateRevenueForecast = () =>
  useRevenueMutation((values: Parameters<typeof revenueService.addForecast>[0]) => revenueService.addForecast(values))

export const useUpdateRevenueForecast = () =>
  useRevenueMutation((args: { id: number; values: UpdateOf<'revenue_forecasts'> }) => revenueService.updateForecast(args.id, args.values))

// "Incassato" crea un movimento: cambiano anche movimenti, saldi e (di conseguenza) tasse.
export const useCollectRevenue = () =>
  useRevenueMutation((input: CollectInput) => revenueService.collect(input), [...invalidate, queryKeys.transactions.all, queryKeys.accounts.all])

export const useLinkForecast = () =>
  useRevenueMutation((args: { forecastId: number; transactionId: number }) => revenueService.link(args.forecastId, args.transactionId))

export const useUnlinkForecasts = () => useRevenueMutation((transactionId: number) => revenueService.unlinkTransaction(transactionId))

export const useSaveClient = () => useRevenueMutation((values: InsertOf<'clients'>) => revenueService.saveClient(values))

export const useCreateClient = () =>
  useRevenueMutation((input: NewClientInput) => revenueService.createClient(input), [...invalidate, queryKeys.classification.all])
