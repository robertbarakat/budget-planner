import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import App from './App.tsx'
import RequireAuth from './components/RequireAuth.tsx'
import HomePage from './pages/HomePage.tsx'
import LoginPage from './pages/LoginPage.tsx'
import CrashPage from './pages/CrashPage.tsx'

// Unico file delle rotte (gli indirizzi stanno in paths.ts).
// Le pagine si scaricano alla prima apertura (Home e Login subito); se il file non arriva si vede CrashPage.
const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({ Component: (await load()).default })

const loading = (
  <p role="status" className="auth-loading">
    Caricamento…
  </p>
)

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <CrashPage /> },
  {
    hydrateFallbackElement: loading,
    errorElement: <CrashPage />,
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <App />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'transactions', lazy: page(() => import('./pages/TransactionsPage.tsx')) },
          { path: 'transactions/new', lazy: page(() => import('./pages/NewTransactionPage.tsx')) },
          { path: 'transactions/:id/edit', lazy: page(() => import('./pages/EditTransactionPage.tsx')) },
          { path: 'cash-flow', lazy: page(() => import('./pages/CashFlowPage.tsx')) },
          { path: 'cash-flow/statistics', lazy: page(() => import('./pages/StatisticsPage.tsx')) },
          { path: 'cash-flow/ai-analysis', lazy: page(() => import('./pages/AiAnalysisPage.tsx')) },
          { path: 'budget', lazy: page(() => import('./pages/BudgetPage.tsx')) },
          { path: 'tax', lazy: page(() => import('./pages/TaxPage.tsx')) },
          { path: 'tax/f24', lazy: page(() => import('./pages/F24Page.tsx')) },
          { path: 'tax/installments', lazy: page(() => import('./pages/InstallmentsPage.tsx')) },
          { path: 'tax/parameters', lazy: page(() => import('./pages/settings/TaxParametersPage.tsx')) },
          { path: 'settings', lazy: page(() => import('./pages/settings/SettingsPage.tsx')) },
          { path: 'settings/structure', lazy: page(() => import('./pages/settings/StructurePage.tsx')) },
          { path: 'settings/accounts', lazy: page(() => import('./pages/settings/AccountsSettingsPage.tsx')) },
          { path: 'settings/recurrences', lazy: page(() => import('./pages/settings/RecurrencesSettingsPage.tsx')) },
          { path: 'settings/clients', lazy: page(() => import('./pages/settings/ClientsSettingsPage.tsx')) },
          { path: 'settings/clients/:id', lazy: page(() => import('./pages/settings/ClientPage.tsx')) },
          { path: 'settings/export', lazy: page(() => import('./pages/settings/ExportSettingsPage.tsx')) },
          { path: '*', lazy: page(() => import('./pages/NotFoundPage.tsx')) },
        ],
      },
    ],
  },
]
