import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSnackbar } from '../components/Snackbar.tsx'
import { budgetService, type BudgetEntryFilters, type ForecastMove } from './budget.service.ts'
import { invalidateAll } from './crud-hooks.ts'
import { exportYearToSheet } from './export.queries.ts'
import { toAppError } from './api-error.ts'
import { queryKeys } from './query-keys.ts'

const invalidate = [queryKeys.budget.all] as const

/** Righe di budget filtrate per anno, mese, voce e origine. */
export function useBudgetEntries(filters: BudgetEntryFilters = {}) {
  return useQuery({
    queryKey: [...queryKeys.budget.entries, 'filtered', filters],
    queryFn: () => budgetService.listEntries(filters),
  })
}

/** Salva (o elimina, con `amount: null`) la riga manuale di una cella del budget. */
export function useSetManualBudgetAmount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { budgetItemId: number; year: number; month: number; amount: number | null; categoryId?: number | null }) =>
      budgetService.setManualAmount(args.budgetItemId, args.year, args.month, args.amount, args.categoryId ?? null),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useClosedMonths(year?: number) {
  return useQuery({
    queryKey: [...queryKeys.budget.closedMonths, 'list', year ?? null],
    queryFn: () => budgetService.listClosedMonths(year),
  })
}

/**
 * Chiude il mese; a chiusura riuscita aggiorna in background il foglio Google dell'anno.
 * L'export non blocca né fa fallire la chiusura: l'esito arriva alla snackbar.
 */
export function useCloseMonth() {
  const queryClient = useQueryClient()
  const { showSuccess, showError } = useSnackbar()
  return useMutation({
    mutationFn: async (args: { year: number; month: number; moves?: readonly ForecastMove[] }): Promise<void> => {
      if (args.moves?.length) await budgetService.closeMonthAndMove(args.year, args.month, args.moves)
      else await budgetService.closeMonth(args.year, args.month)
    },
    onSuccess: async (_closed, args) => {
      await invalidateAll(queryClient, [...invalidate, queryKeys.revenue.all])
      exportYearToSheet(args.year).then(
        () => showSuccess('Mese chiuso. Foglio Google aggiornato.'),
        (error: unknown) => showError(`Mese chiuso, ma l'export su Google non è riuscito: ${toAppError(error).message}`),
      )
    },
  })
}

export function useReopenMonth() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { year: number; month: number }) => budgetService.reopenMonth(args.year, args.month),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}
