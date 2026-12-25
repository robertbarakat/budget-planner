import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createCrudHooks, invalidateAll } from './crud-hooks.ts'
import { queryKeys } from './query-keys.ts'
import { taxService, type ApplyCreditInput, type PayF24Input, type SavePlanInput, type TaxParametersValues } from './tax.service.ts'

// Parametri, rate e scadenze alimentano la riga "Imposte" del budget: invalidiamo anche il budget.
const invalidate = [queryKeys.tax.all, queryKeys.budget.all] as const

const parameters = createCrudHooks({ service: taxService.parameters, key: queryKeys.tax.parameters, invalidate })
export const useTaxParametersList = parameters.useList

const plans = createCrudHooks({ service: taxService.installmentPlans, key: queryKeys.tax.installmentPlans, invalidate })
export const useInstallmentPlans = plans.useList
export const useUpdateInstallmentPlan = plans.useUpdate

const installments = createCrudHooks({ service: taxService.installments, key: queryKeys.tax.installments, invalidate })
export const useAllInstallments = installments.useList

const planLines = createCrudHooks({ service: taxService.installmentLines, key: queryKeys.tax.installmentLines, invalidate })
export const useInstallmentLines = planLines.useList

const deadlines = createCrudHooks({ service: taxService.f24Deadlines, key: queryKeys.tax.f24Deadlines, invalidate })
export const useF24Deadlines = deadlines.useList
export const useUpdateF24Deadline = deadlines.useUpdate

const credits = createCrudHooks({ service: taxService.credits, key: queryKeys.tax.credits, invalidate })
export const useTaxCredits = credits.useList

export function useSaveCreditAmount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: Parameters<typeof taxService.saveCreditAmount>) => taxService.saveCreditAmount(...args),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useApplyCredit() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ApplyCreditInput) => taxService.applyCredit(input),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useTaxParameters(year: number) {
  return useQuery({
    queryKey: [...queryKeys.tax.parameters, 'year', year],
    queryFn: () => taxService.getParametersForYear(year),
  })
}

export function useF24DeadlinesDueInYear(year: number) {
  return useQuery({
    queryKey: [...queryKeys.tax.f24Deadlines, 'due-year', year],
    queryFn: () => taxService.listDeadlinesDueInYear(year),
  })
}

export function useSaveTaxParameters() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { year: number; values: TaxParametersValues }) =>
      taxService.saveParametersForYear(args.year, args.values),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useLinkDeadlineToTransaction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: { deadlineId: number; transactionId: number | null }) =>
      taxService.linkDeadlineToTransaction(args.deadlineId, args.transactionId),
    onSuccess: () => invalidateAll(queryClient, [...invalidate, queryKeys.transactions.all]),
  })
}

export function usePayF24() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: PayF24Input) => taxService.payF24(input),
    onSuccess: () => invalidateAll(queryClient, [...invalidate, queryKeys.transactions.all, queryKeys.accounts.all]),
  })
}

export function useSaveInstallmentPlan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SavePlanInput) => taxService.saveInstallmentPlan(input),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useCancelInstallmentPlan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (planId: number) => taxService.cancelInstallmentPlan(planId),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}

export function useEditInstallmentRate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (rows: Parameters<typeof taxService.editInstallmentRate>[0]) => taxService.editInstallmentRate(rows),
    onSuccess: () => invalidateAll(queryClient, invalidate),
  })
}
