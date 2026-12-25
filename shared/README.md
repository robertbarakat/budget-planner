# Shared

Pacchetto `budget-planner-shared`: tipi e funzioni pure di calcolo, usati da `frontend/` e `backend/` (entrambi già collegati con `"budget-planner-shared": "file:../shared"`). Espone direttamente i sorgenti TS (`src/index.ts`). Le regole sono in `CLAUDE.md`.

## Comandi
```bash
npm install
npm run lint        # oxlint --deny-warnings
npm test            # vitest: 18 file, 120 test
npm run build       # solo controllo dei tipi (tsc --noEmit)
npm run gen:types   # rigenera src/database.types.ts dal DB locale
```

## Uso
```ts
import { sumCents } from 'budget-planner-shared'
```
Ogni nuova funzione (e i suoi tipi) si esporta da `src/index.ts`.

## Tipi del database
`src/database.types.ts` è generato: non si modifica a mano. Gli alias di dominio (`Transaction`, `BudgetEntry`, `RevenueForecast`…) stanno in `src/domain.ts`.
Dopo ogni migrazione (con `docs/schema.md`): `cd ../database && npx supabase start` (serve Docker), poi `cd ../shared && npm run gen:types && npm run build`. Se una nuova tabella serve al codice, aggiungi l'alias in `src/domain.ts`.

## Funzioni esportate
Importi sempre in centesimi interi, salvo dove indicato (i `numeric(12,2)` del DB si convertono con `eurosToCents`).

| Funzione | Cosa calcola (input principali) |
|---|---|
| `eurosToCents`, `sumCents` | euro -> centesimi; somma di centesimi |
| `percentOfCents(cents, percent)` | percentuale (max 2 decimali) di un importo, arrotondata half up |
| `computeAccountBalances(openingBalances, transactions)` | saldo per conto e totale (iniziale + entrate − spese ± trasferimenti) |
| `computeOpeningBalancesFromCurrent` | saldi iniziali dell'anno dai saldi attuali meno i movimenti, con scarto dal totale atteso |
| `computeMonthlyValues({ year, budgetItems, budgetEntries, transactions, closedMonths })` | per voce e mese: previsto, reale, valore mostrato (reale se mese chiuso); segno da `kind`, trasferimenti esclusi |
| `computeCashBalances(year, openingBalanceCents, values)` | flusso e saldo progressivo di cassa per i 12 mesi, con mese chiuso/previsto |
| `aggregateMonthlyValues(structure, values)` | somme per voce, macro-area, mese e anno, con scostamento (reale − previsto) |
| `generateRecurrenceDueDates({ frequency, startDate, endDate, referenceDate, horizonMonths })` | date `YYYY-MM-DD` delle scadenze; il giorno di `startDate` è l'àncora (fine mese: ultimo giorno) |
| `filterStatTransactions`, `totalsOf`, `monthlyTotals`, `breakdownByArea` | statistiche: filtro movimenti, totali entrate/uscite, totali per mese, peso per macro-area e voce |
| `computeTaxableBaseAndInps(collectionsCents, { profitabilityCoefficient, inpsRate })` | base imponibile e INPS dovuta |
| `computeSubstituteTax({ year, taxableBaseCents, substituteTaxRate, inpsPayments, deductInstalments })` | imposta sostitutiva con deduzione dell'INPS versata nell'anno (cassa) |
| `computeAdvancesAndBalance({ year, activityStartYear, dueCents, advanceBaseCents, paidAdvancesCents, rules })` | acconti e saldo di imposta o INPS; nessun acconto nel primo anno; eventuale credito |
| `buildF24Calendar({ year, sources, installments })` | scadenze F24 dell'anno (acconti, saldi, rate), ordinate, con totale |
| `summarizeInstallmentPlan({ plannedAmountCents, installments })` | rateizzazione: totale rate, interessi per differenza, residuo, prossima rata |
| `buildInstallmentSchedule({ lines, count, firstDueDate })` | piano rate mensile per riga: quota capitale e interessi |
| `installmentDueDate(firstDueDate, number)` | data proposta di una rata F24: la prima alla data dell'F24, poi il 16 (20 ad agosto) |
| `installmentInterestBasisPoints(number)`, `addMonthsIso(date, months)` | interesse in punti base della rata n; data ISO più mesi (fine mese limitato) |
| `normalizeImportedRows(rows, options)`, `parseAmountCents` | import storico: righe grezze -> movimenti normalizzati e scarti; lettura importi |
| `parseMappingRules`, `mapImportedTransactions`, `normalizeMappingText` | import storico: regole di mappatura categoria/commento -> voce, applicazione alle righe |
| `totalsFromTransactions`, `diffTotals`, `diffBalances` | riconciliazione dell'import: totali per anno/conto/tipo e differenze con l'atteso |
