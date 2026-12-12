import { useMutation, useQuery } from '@tanstack/react-query'
import { accountsService } from './accounts.service.ts'
import { budgetService } from './budget.service.ts'
import { classificationService } from './classification.service.ts'
import { exportService, type ExportResult } from './export.service.ts'
import { queryKeys } from './query-keys.ts'
import { transactionsService } from './transactions.service.ts'
import { buildExportTables, type ExportInput } from '../lib/export-tables.ts'

/** Legge dal database tutto ciò che serve alle tabelle di un anno (sempre dati freschi, fuori dalla cache). */
export async function loadExportInput(year: number): Promise<ExportInput> {
  const [entries, transactions, closedMonths, openingBalances, areas, items, categories, accounts] = await Promise.all([
    budgetService.listEntries({ year }),
    transactionsService.listForYear(year),
    budgetService.listClosedMonths(year),
    accountsService.listOpeningBalances(year),
    classificationService.macroAreas.list(),
    classificationService.budgetItems.list(),
    classificationService.categories.list(),
    accountsService.accounts.list(),
  ])
  return {
    year,
    areas: areas.map((a) => ({ id: a.id, name: a.name, archived: a.archived, sortOrder: a.sort_order })),
    budgetItems: items.map((i) => ({
      id: i.id,
      macroAreaId: i.macro_area_id,
      name: i.name,
      kind: i.kind,
      archived: i.archived,
      sortOrder: i.sort_order,
    })),
    entries: entries.map((e) => ({ budgetItemId: e.budget_item_id, year: e.year, month: e.month, amount: e.amount })),
    transactions: transactions.map((t) => ({
      id: t.id,
      type: t.type,
      budgetItemId: t.budget_item_id,
      categoryId: t.category_id,
      transactionDate: t.transaction_date,
      amount: t.amount,
      accountId: t.account_id,
      destinationAccountId: t.destination_account_id,
      comment: t.comment,
      tag: t.tag,
    })),
    closedMonths: closedMonths.map((c) => ({ year: c.year, month: c.month })),
    openingBalance: openingBalances.reduce((sum, row) => sum + row.amount, 0),
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
  }
}

/** Carica i dati dell'anno, costruisce le tre tabelle e le scrive nel foglio Google. */
export async function exportYearToSheet(year: number): Promise<ExportResult> {
  return exportService.exportYear(year, buildExportTables(await loadExportInput(year)))
}

/** Export manuale di un anno (Impostazioni > Export). */
export function useExportYear() {
  return useMutation({ mutationFn: (year: number) => exportYearToSheet(year), meta: { handledInline: true } })
}

/** Primo anno con dati, per l'elenco degli anni. */
export function useFirstDataYear() {
  return useQuery({ queryKey: [...queryKeys.export.all, 'first-year'], queryFn: () => exportService.firstDataYear() })
}
