import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import { budgetService } from '../api/budget.service.ts'
import { useBudgetItems, useCategories, useMacroAreas } from '../api/classification.queries.ts'
import { queryKeys } from '../api/query-keys.ts'
import { useAllInstallments, useF24Deadlines, useTaxCredits, useTaxParametersList } from '../api/tax.queries.ts'
import { transactionsService } from '../api/transactions.service.ts'
import { selectProfessionalIncomes, toSummaryParameters, type TaxSummary, type TaxSummaryParameters } from '../lib/tax-summary.ts'
import { buildTaxChain, type ChainCredit, type ChainDeadline, type ChainInstallment, type ChainYear, type YearTax } from '../lib/tax-chain.ts'
import { loadStatus, type LoadStatus } from '../lib/query-status.ts'

export interface TaxSummaryState {
  status: LoadStatus
  /** Parametri dell'anno (null se mancano o sono incompleti). */
  parameters: TaxSummaryParameters | null
  /** Riepilogo dell'anno; null se mancano i parametri o i dati non sono ancora arrivati. */
  summary: TaxSummary | null
  /** Tasse effettive (solo incassato): riepilogo, credito e saldi decisi dell'anno. */
  tax: YearTax | null
  /** Tasse previste (incassato più previsioni): quelle del budget. */
  planned: YearTax | null
  previous: YearTax | null
  /** Dicembre dell'anno prima è chiuso: il credito si può scalare. */
  previousYearClosed: boolean
  deadlines: ChainDeadline[]
  installments: ChainInstallment[]
  credits: ChainCredit[]
}

/**
 * Riepilogo fiscale di un anno dai dati dell'app, calcolato in catena dal primo anno di attività:
 * usato dalla pagina Fiscale e dal calendario F24.
 */
export function useTaxSummary(year: number): TaxSummaryState {
  const parameters = useTaxParametersList()
  const deadlines = useF24Deadlines()
  const installments = useAllInstallments()
  const credits = useTaxCredits()
  const categories = useCategories()
  const budgetItems = useBudgetItems()
  const macroAreas = useMacroAreas()

  const start = Math.min(...(parameters.data ?? []).map((p) => p.activity_start_year), year)
  const years = parameters.data ? Array.from({ length: year - start + 1 }, (_, i) => start + i) : []
  // Stesse chiavi di cache delle viste annuali.
  const entries = useQueries({
    queries: years.map((y) => ({ queryKey: [...queryKeys.budget.entries, 'filtered', { year: y }], queryFn: () => budgetService.listEntries({ year: y }) })),
  })
  const transactions = useQueries({
    queries: years.map((y) => ({ queryKey: [...queryKeys.transactions.all, 'year', y], queryFn: () => transactionsService.listForYear(y) })),
  })
  const closed = useQueries({
    queries: years.map((y) => ({ queryKey: [...queryKeys.budget.closedMonths, 'list', y], queryFn: () => budgetService.listClosedMonths(y) })),
  })

  const status = loadStatus(parameters, deadlines, installments, credits, categories, budgetItems, macroAreas, ...entries, ...transactions, ...closed)
  // Le letture per anno sono in numero variabile: per sapere se sono cambiate basta quando sono state aggiornate.
  const yearsVersion = [...entries, ...transactions, ...closed].map((q) => q.dataUpdatedAt).join()

  const data = useMemo(() => {
    if (status !== 'ready') return null
    const professionalIncomeItems = new Set(
      budgetItems.data!.filter((i) => i.kind === 'income' && macroAreas.data!.some((m) => m.id === i.macro_area_id && m.is_professional)).map((i) => i.id),
    )
    const chainYears: ChainYear[] = years.map((y, i) => ({
      year: y,
      parameters: toSummaryParameters(parameters.data!.find((p) => p.year === y)),
      incomes: selectProfessionalIncomes(transactions[i]!.data!, categories.data!, budgetItems.data!, macroAreas.data!),
      forecast: entries[i]!.data!.filter((e) => e.year === y && professionalIncomeItems.has(e.budget_item_id)).map((e) => ({ month: e.month, amount: Number(e.amount) })),
      closedMonths: closed[i]!.data!.filter((c) => c.year === y).map((c) => c.month),
    }))
    return {
      chainYears,
      deadlines: deadlines.data!.map((d) => ({ ...d, amount: Number(d.amount) })),
      // Le rate contano anche se la rateizzazione è archiviata: archiviare nasconde e basta.
      installments: installments.data!.map((i) => ({ ...i, principal: Number(i.principal) })),
      credits: credits.data!.map((c) => ({ year: c.year, tax: c.tax, manual_amount: c.manual_amount, first_amount: Number(c.first_amount), second_amount: Number(c.second_amount) })),
    }
    // Gli array di useQueries cambiano a ogni render: li rappresenta yearsVersion.
  }, [status, year, yearsVersion, parameters.data, deadlines.data, installments.data, credits.data, categories.data, budgetItems.data, macroAreas.data])

  return useMemo(() => {
    const currentYear = new Date().getFullYear()
    const chain = data ? buildTaxChain(data.chainYears, data.deadlines, data.installments, data.credits, currentYear, 'effective') : null
    const planned = data ? buildTaxChain(data.chainYears, data.deadlines, data.installments, data.credits, currentYear, 'planned') : null
    const tax = chain?.get(year) ?? null
    return {
      status,
      parameters: tax?.parameters ?? null,
      summary: tax?.summary ?? null,
      tax,
      planned: planned?.get(year) ?? null,
      previous: chain?.get(year - 1) ?? null,
      previousYearClosed: data?.chainYears.find((y) => y.year === year - 1)?.closedMonths.includes(12) ?? false,
      deadlines: data?.deadlines ?? [],
      installments: data?.installments ?? [],
      credits: data?.credits ?? [],
    }
  }, [status, data, year])
}
