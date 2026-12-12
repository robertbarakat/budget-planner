import type { ReactNode } from 'react'
import { paths } from '../paths.ts'
import { AccountsIcon, BudgetIcon, CashFlowIcon, CategoriesIcon, ClientsIcon, ExportIcon, HomeIcon, RecurrencesIcon, TaxIcon, TransactionsIcon } from './icons.tsx'

/** Icona di ogni voce di navigazione, condivisa da barra inferiore, barra laterale e menu. */
export const navIcons: Record<string, ReactNode> = {
  [paths.home]: <HomeIcon />,
  [paths.transactions]: <TransactionsIcon />,
  [paths.cashFlow]: <CashFlowIcon />,
  [paths.budget]: <BudgetIcon />,
  [paths.tax]: <TaxIcon />,
  [paths.settingsAccounts]: <AccountsIcon />,
  [paths.settingsStructure]: <CategoriesIcon />,
  [paths.settingsRecurrences]: <RecurrencesIcon />,
  [paths.settingsClients]: <ClientsIcon />,
  [paths.settingsExport]: <ExportIcon />,
}
