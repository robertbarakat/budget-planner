# Frontend

PWA React 19 + Vite + TypeScript (React Query, Radix UI, React Router, Chart.js, CSS puro con token). Parla solo con Supabase tramite `@supabase/supabase-js`; i tipi e i calcoli puri vengono da `shared/` (`budget-planner-shared`). Regole di lavoro: `CLAUDE.md` di questa cartella.

## Comandi (da `frontend/`)
- `npm run dev`: server di sviluppo su `http://localhost:5173` (in `.claude/launch.json`: `--port 5173 --strictPort`).
- `npm run lint`: Oxlint con `--deny-warnings`.
- `npm test`: Vitest (jsdom), 75 file e 472 test. I test non toccano mai Supabase: `vite.config.ts` imposta un indirizzo locale inesistente e una chiave finta.
- `npm run build`: `tsc -b && vite build`, output in `dist/`. Un plugin scrive in `dist/sw.js` un id di build (rilevamento nuova versione) e l'elenco dei file JS e CSS da scaricare subito. Il CSS è un file solo.
- `npm run preview`: serve `dist/`.

## Variabili
`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (pubbliche; modello in `.env.example` alla radice), lette da `src/api/env.ts`. `frontend/.env.local` punta al **DB vero**: per provare in locale usa Supabase locale (`http://127.0.0.1:54321`, da `database/`) con un utente di prova, passando le variabili nel comando, per esempio `VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npm run dev`. Mai l'utente vero, mai scritture sul DB vero.

## Cartelle (`src/`)
- `api/`: livello dati. Un servizio per area (`*.service.ts`) e gli hook React Query (`*.queries.ts`); `supabase.ts`, `env.ts`, `base-service.ts` (CRUD generico, `ArchivableService`), `query-keys.ts`, `query-client.ts`, `api-error.ts` (`AppError` in italiano), `month-range.ts`, `year-data.queries.ts` (`useYearData`: righe di budget, movimenti, mesi chiusi e saldi iniziali di un anno).
- `pages/`: una pagina per rotta, `pages/settings/` per le impostazioni; hook di composizione `use-year-inputs.ts`, `use-tax-summary.ts`, `use-transaction-form-options.ts`.
- `components/`: componenti condivisi (ognuno con il suo `.css`), navigazione in `nav-items.ts`.
- `lib/`: funzioni pure della UI (formattazione, periodi, griglia budget, flusso di cassa, riepilogo fiscale, prefill scadenze, `analysis-payload.ts`).
- `styles/`: `tokens.css` (token), `base.css` (reset), `breakpoints.ts` (allineato ai token da un test).
- `paths.ts` (indirizzi), `routes.tsx` (unico file delle rotte; le pagine si scaricano alla prima apertura, Home e Login subito), `public/` (manifest, icone, `sw.js`).

## Mappa: rotta, pagina, dati
Tutte le rotte tranne `/login` stanno dietro `RequireAuth`. Gli hook sono in `src/api/<area>.queries.ts`; "classificazione" = `macro_areas`, `budget_items`, `categories`.

| Rotta | Pagina | Hook / dati | Tabelle e RPC |
|---|---|---|---|
| `/login` | `LoginPage` | `useSession` (`AuthService`) | Supabase Auth |
| `/` | `HomePage` | `useYearData` (via `useYearInputs`), classificazione, `useAccounts`; `CurrentBalances`, `RecentTransactions`, `UpcomingDues` (ricorrenze, `useF24Deadlines`) | `budget_entries`, `transactions`, `closed_months`, `opening_balances`, `accounts`, classificazione, `recurrence_occurrences`, `recurrences`, `f24_deadlines` |
| `/transactions` | `TransactionsPage` | `useTransactions`, `useDeleteTransaction`, `useAccounts`, `useCategories` | `transactions`, `accounts`, `categories` |
| `/transactions/new` | `NewTransactionPage` | `useCreateTransaction`, `useLinkDeadlineToTransaction`, opzioni del form | `transactions`, `f24_deadlines` (collegamento F24), `accounts`, classificazione |
| `/transactions/:id/edit` | `EditTransactionPage` | `useTransaction`, `useUpdateTransaction` | `transactions` |
| `/cash-flow` | `CashFlowPage` | `useYearData` (via `useYearInputs`), `useCategories`; `MonthCloseDialog` con `useCloseMonth`/`useReopenMonth` | `budget_entries`, `transactions`, `closed_months`, `opening_balances`, classificazione. Chiudere un mese fa eliminare dal trigger DB le `revenue_forecasts` incassate in quel mese |
| `/cash-flow/statistics` | `StatisticsPage` | `useYearTransactions`, `useAccounts`, classificazione | `transactions`, `accounts`, classificazione |
| `/cash-flow/ai-analysis` | `AiAnalysisPage` | `useInsights` (`InsightsService`) | `insights`, letta **direttamente da Supabase** (RLS, utente autenticato): non passa da `/api/ai`. `lib/analysis-payload.ts` valida il payload |
| `/budget` | `BudgetPage` | `useYearData`, `useBudgetEntries`, `useSetManualBudgetAmount`, classificazione (`useReorderMacroAreas`) | `budget_entries` (righe manuali), `closed_months`, `transactions`, `opening_balances`, classificazione |
| `/tax` | `TaxPage` | `useTaxSummary` (parametri, piani e rate, scadenze F24, `useYearData`, classificazione) | `tax_parameters`, `installment_plans`, `installments`, `f24_deadlines`, `budget_entries`, `transactions`, classificazione |
| `/tax/f24` | `F24Page` | `useTaxSummary`, `useLinkDeadlineToTransaction`, `useYearTransactions`; `PayF24Dialog`, `SplitPlanDialog`, `F24RateDialog`, `F24AmountDialog` | `f24_deadlines`, `transactions`, `installments`; RPC `pay_f24`, `save_installment_plan`, `edit_installment_rate`. Il ricalcolo è in `TaxSyncBanner` (`tax_snapshot`, `sync_taxes`) |
| `/tax/installments` | `InstallmentsPage` | `useInstallmentPlans`, `useAllInstallments`, `useInstallmentLines`, `useF24Deadlines`, `useUpdateInstallmentPlan`; `InstallmentPlanFormDialog` (`useCreateInstallmentPlanFromSchedule`, `useRebuildInstallmentPlan`) | `installment_plans`, `installments`, `installment_lines`, `f24_deadlines` |
| `/tax/parameters` | `TaxParametersPage` | `useTaxParameters`, `useTaxParametersList`, `useSaveTaxParameters` | `tax_parameters` |
| `/settings` | `SettingsPage` | indice delle impostazioni | nessuna |
| `/settings/structure` | `StructurePage` | albero macro-aree > voci > categorie: aggiunta, rinomina, archiviazione, «Sposta» | `macro_areas`, `budget_items`, `categories`, `recurrences` (lettura), RPC `move_category` |
| `/settings/accounts` | `AccountsSettingsPage` | `useAccounts` e CRUD, `OpeningBalances` | `accounts`, `opening_balances`, `transactions` (conti in uso) |
| `/settings/recurrences` | `RecurrencesSettingsPage` | `useRecurrences`, `useCreateRecurrenceWithOccurrences`, `useUpdateRecurrenceWithOccurrences`, `useChangeOccurrenceAmount`, `useArchiveRecurrence` | `recurrences`, `recurrence_occurrences`; RPC `apply_recurrence`, `regenerate_recurrence_occurrences`, `archive_recurrence` |
| `/settings/clients` | `ClientsSettingsPage` | `useOpenForecasts`, `useYearTransactions`, `useCreateClient`, classificazione | `revenue_forecasts`, `transactions`, `budget_items`, `macro_areas`; RPC `create_client`. I "clienti" sono le voci di entrata della macro-area professionale |
| `/settings/clients/:id` | `ClientPage` | `useClients`, `useRevenueForecasts`, `useCollectRevenue`, `useLinkForecast`, `useTransactions`, `useClosedMonths` | `clients`, `revenue_forecasts` (+ trigger DB che ricalcola le righe `revenue_driver`), `transactions`; RPC `collect_revenue`, `link_revenue_forecast` |
| `/settings/export` | `ExportSettingsPage` | `useExportYear` (carica i dati dell'anno, `lib/export-tables.ts` costruisce le tre schede, `ExportService` le invia a `POST /api/export` con il token della sessione), `useFirstDataYear` | legge `budget_entries`, `transactions`, `closed_months`, `opening_balances`, `accounts`, classificazione; scrive solo nel foglio Google `Budget Planner <anno>` (già esistente) tramite `/api/export` |
| `*` | `NotFoundPage` | nessuno | nessuna |

`/cash-flow` e `/budget` non chiamano `/api/export`, ma chiudere un mese (`useCloseMonth`) avvia in background l'export dell'anno (`exportYearToSheet`): l'esito va alla snackbar e non fa fallire la chiusura. `/api/export` è l'unica chiamata del frontend fuori da Supabase.

