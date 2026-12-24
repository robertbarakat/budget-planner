# Architettura (la mappa)

Colonne, firme ed errori: `docs/schema.md`. Regole fiscali e viste: `docs/specifica.md`. Qui solo come sono collegati i pezzi. Stato verificato il 24/12/2026.

## 1. Panoramica
- **Frontend** (`frontend/`): PWA React + Vite + TS (React Query, Radix, CSS puro), pubblicata da Vercel (da `main`). Parla direttamente con Supabase (chiave pubblica + utente loggato, RLS). Il service worker `public/sw.js` mette in cache solo l'app (shell, JS e CSS), mai i dati.
- **Funzioni `/api`** (`backend/api/`, riesportate da `api/` nella radice): `health`, `ai` (usata dalla routine IA) ed `export` (usata dal frontend).
- **Database** (`database/`): Supabase Postgres (progetto unico per preview e produzione) con RLS su tutte le tabelle, funzioni SQL, trigger e un job `pg_cron`.
- **`shared/`** (`budget-planner-shared`): tipi (`database.types.ts` generato) e funzioni pure di calcolo, sorgenti TS usati da frontend e backend.

```mermaid
flowchart LR
  U[Utente] --> FE[Frontend PWA<br/>Vercel]
  FE -->|chiave pubblica + RLS<br/>tabelle e RPC| DB[(Supabase Postgres<br/>RLS, trigger, pg_cron)]
  R[Routine IA<br/>mensile, attiva] -->|Bearer AI_ROUTINE_KEY<br/>aggiunto dalla rete| API["/api/ai<br/>Vercel"]
  API -->|service role key| DB
  CRON[pg_cron 00:05 UTC] --> DB
  SH[shared/<br/>calcoli puri] -.usato da.-> FE
  SH -.usato da.-> BE[backend/<br/>api + script import]
  API --- BE
```

## 2. Schema del database (17 tabelle)
Tutte con RLS e policy `<tabella>_owner` per `authenticated`; `anon` senza privilegi. Le FK sono `ON DELETE RESTRICT` salvo dove indicato.

```mermaid
erDiagram
  %% classificazione
  macro_areas ||--o{ budget_items : "macro_area_id"
  budget_items ||--o{ categories : "budget_item_id"
  %% conti e movimenti
  accounts ||--o{ opening_balances : "account_id"
  accounts ||--o{ transactions : "account_id"
  accounts |o--o{ transactions : "destination_account_id"
  categories |o--o{ transactions : "category_id"
  budget_items |o--o{ transactions : "budget_item_id"
  %% budget e mesi chiusi
  budget_items ||--o{ budget_entries : "budget_item_id"
  categories |o--o{ budget_entries : "category_id"
  closed_months {
    bigint id PK
    smallint year
    smallint month
  }
  %% ricorrenze
  budget_items ||--o{ recurrences : "budget_item_id"
  categories ||--o{ recurrences : "category_id"
  accounts ||--o{ recurrences : "account_id"
  recurrences ||--o{ recurrence_occurrences : "recurrence_id"
  budget_entries |o--o{ recurrence_occurrences : "budget_entry_id"
  transactions |o--o{ recurrence_occurrences : "transaction_id SET NULL"
  %% previsioni di incasso
  budget_items ||--o{ revenue_forecasts : "budget_item_id"
  %% fisco
  tax_parameters {
    bigint id PK
    smallint year
  }
  installment_plans ||--o{ installments : "plan_id"
  installment_plans ||--o{ installment_lines : "plan_id CASCADE"
  installments |o--o{ f24_deadlines : "installment_id"
  transactions |o--o{ f24_deadlines : "transaction_id"
  %% IA
  insights {
    date month PK
  }
```

- Senza FK: `closed_months` (`unique (year, month)`), `tax_parameters` (`unique (year)`), `insights` (PK `month`, primo del mese; `payload` ≤128 KB, `memory` ≤32 KB).
- `budget_items.kind` (`income`/`expense`) decide il segno: gli importi sono sempre positivi. `budget_items.tax_role` (enum `tax_role`, unico) lega le voci alle imposte.
- Nessun vincolo di unicità su `budget_entries` (voce+anno+mese+origine): più righe coesistono e i calcoli le sommano. `budget_entries.source`: `manual`, `revenue_driver`, `recurrence`, `tax`.
- I "clienti" dell'app sono le voci di budget della macro-area `is_professional` (Impostazioni > Clienti). Le vecchie tabelle `clients`, `client_rates`, `worked_days` sono state eliminate (migrazione `20261205161636`).

## 3. Funzioni SQL, trigger, job
Tutte `security invoker` (valgono le RLS di chi chiama); firme ed errori in `docs/schema.md`.

| Nome | Tipo | Chi la chiama | Effetto |
|---|---|---|---|
| `apply_recurrence` | RPC | frontend | crea per ogni data una riga `budget_entries` (`recurrence`) + una `recurrence_occurrences`; idempotente per data |
| `regenerate_recurrence_occurrences` | RPC | frontend | dopo la modifica di una ricorrenza: elimina/riallinea le scadenze future non modificate a mano e crea le mancanti |
| `archive_recurrence` | RPC | frontend | archivia e elimina le scadenze future non modificate (con le loro righe di budget) |
| `replace_tax_entries` | RPC | frontend | sostituisce le righe `tax` del budget in un intervallo di mesi, senza toccare le altre origini |
| `move_category` | RPC | frontend (Voci e categorie, «Sposta») | sposta una categoria su un'altra voce; movimenti, budget e ricorrenze la seguono in cascata |
| `sync_recurrence_classification` | funzione trigger | trigger su `recurrences` | se la ricorrenza cambia voce o categoria, le scadenze non ancora registrate seguono |
| `prevent_archiving_recurring_category`, `prevent_archiving_with_recurrences` | funzioni trigger | trigger su `categories`, `budget_items`, `macro_areas` | non si archivia un elemento con una ricorrenza in corso |
| `prevent_recurrence_on_archived` | funzione trigger | trigger su `recurrences` | non si crea, ripristina o prolunga una ricorrenza sotto un elemento archiviato |
| `import_transactions` | RPC | script `backend/src/import` | import storico di movimenti (già eseguito il 14/11/2026) |
| `register_due_recurrence_transactions` | funzione | cron | registra come movimenti reali le scadenze passate non ancora registrate |
| `monthly_summary` | funzione | solo `ai_context` | una riga per mese/voce/categoria: reale, previsto, tipo, `is_tax`, `is_closed` |
| `ai_context` | funzione | `/api/ai` (GET) | JSON ≤45.000 caratteri con il contesto per l'analisi IA |
| `sync_revenue_forecast_entry` | funzione | trigger `revenue_forecasts_sync` | ricalcola la riga `revenue_driver` di voce+mese di incasso (somma giorni × tariffa); non tocca i mesi chiusi |
| `delete_collected_revenue_forecasts` | funzione trigger | trigger `closed_months_delete_collected_forecasts` (insert su `closed_months`) | elimina le previsioni con mese di incasso = mese chiuso |
| `sync_occurrence_budget_entry_amount` | trigger `recurrence_occurrences_sync_amount` | trigger | l'importo di una scadenza si copia nella sua riga di budget |
| `delete_occurrence_budget_entry` | trigger `recurrence_occurrences_delete_entry` | trigger | eliminare una scadenza elimina la sua riga di budget |
| `flag_manually_modified_occurrence` | trigger `recurrence_occurrences_flag_modified` (before) | trigger | marca `is_manually_modified` se l'importo cambia fuori da `regenerate` |

`revenue_forecasts_sync_trigger` è la funzione del trigger `revenue_forecasts_sync` (insert/update/delete su `revenue_forecasts`). Job `pg_cron` `register-due-recurrence-transactions`, `5 0 * * *` (00:05 UTC): `register_due_recurrence_transactions(current_date)`. Tutti gli altri calcoli (saldi, valori mensili, calendario F24, date delle ricorrenze) sono in `shared/`, non nel DB.

## 4. API (`/api`)
Vercel rileva solo `api/` nella radice: `api/ai.ts`, `api/export.ts` e `api/health.ts` riesportano `backend/api/*.js`.

| Metodo e percorso | Auth | Cosa fa |
|---|---|---|
| `GET /api/health` | nessuna | `200 {"status":"ok"}` |
| `GET /api/ai` (o `?view=context`) | `Authorization: Bearer <AI_ROUTINE_KEY>` (≥32 caratteri, confronto timing-safe) | `{ context: ai_context(oggi), previous: {month, memory} \| null }` |
| `GET /api/ai?view=latest` / `?view=history` | idem | ultima analisi / ultime 24 (`insights`) |
| `POST /api/ai` | idem | salva l'analisi del mese (upsert su `insights`); corpo ≤160.000 byte (413), validazione rigida, campi sconosciuti rifiutati, ogni `budget_item_id` deve esistere (400) |
| `PUT`/`PATCH`/`DELETE /api/ai` | idem | `405` |
| `POST /api/export` | `Authorization: Bearer <token Supabase dell'utente loggato>` | riceve dal frontend le tabelle già calcolate (`year`, schede `Budget annuo`, `Flusso di cassa`, `Movimenti`) e le riscrive nel foglio Google `Budget Planner <anno>` della cartella condivisa; non crea file (404 se il foglio manca, 409 se ce ne sono due, 502 se Google rifiuta). Corpo ≤3.000.000 byte. Gli altri metodi: `405` |

Limiti dei campi e codici d'errore: `backend/README.md`.

## 5. Accesso ai dati dal frontend
Il frontend usa la chiave pubblica (`VITE_SUPABASE_ANON_KEY`) con l'utente loggato, quindi vale la RLS. `/api/ai` usa invece la **service role key** (aggira la RLS): legge `ai_context`, `insights`, gli id di `budget_items`; scrive solo `insights`. Livello dati: `frontend/src/api/` (`BaseService`/`ArchivableService` = CRUD generico; archiviabili: `macro_areas`, `budget_items`, `categories`, `accounts`), query React Query in `*.queries.ts`, chiavi in `query-keys.ts`.

| Servizio | Tabelle | RPC |
|---|---|---|
| `ClassificationService` | `macro_areas`, `budget_items`, `categories` | `move_category` |
| `AccountsService` | `accounts`, `opening_balances`, `transactions` | – |
| `TransactionsService` | `transactions` | – |
| `BudgetService` | `budget_entries`, `closed_months` | – |
| `RecurrencesService` | `recurrences`, `recurrence_occurrences` | `apply_recurrence`, `regenerate_recurrence_occurrences`, `archive_recurrence` |
| `RevenueService` | `revenue_forecasts` | – |
| `TaxService` | `tax_parameters`, `installment_plans`, `installments`, `installment_lines`, `f24_deadlines` | `replace_tax_entries` |
| `ExportService` | nessuna (i dati li leggono gli altri servizi) | `POST /api/export` con il token della sessione |
| `InsightsService` | `insights` (lettura diretta: la pagina Analisi IA non passa da `/api/ai`) | – |

Rotte (`frontend/src/paths.ts`): `/`, `/login`, `/transactions[/new|/:id/edit]`, `/cash-flow` (+ `/statistics`, `/ai-analysis`), `/budget`, `/tax` (+ `/f24`, `/installments`, `/parameters`), `/settings` (+ `/structure`, `/accounts`, `/recurrences`, `/clients`, `/export`). Pagine in `frontend/src/pages/`, calcoli di vista in `frontend/src/lib/` e `shared/src/`.

## 6. Flussi
**Chiusura del mese** (`BudgetService.closeMonth`, dialog `MonthCloseDialog`)
1. Insert in `closed_months` (riaprire = delete della riga).
2. Il trigger elimina le `revenue_forecasts` con quel mese di incasso; la riga `revenue_driver` resta (il sync esce perché il mese è chiuso). Riaprire non ripristina le previsioni.
3. `computeMonthlyValues` (`shared/`) mostra il reale per i mesi chiusi e il previsto per gli altri; `applyTaxEntries` salta i mesi chiusi.

**Ricorrenze** (`RecurrencesService`, pagina `/settings/recurrences`)
1. Crea: insert in `recurrences`, date da `generateRecurrenceDueDates` (`shared/`), poi `apply_recurrence` (righe `recurrence` + scadenze).
2. Allunga/modifica: update della ricorrenza, poi `regenerate_recurrence_occurrences` sulle sole scadenze future: elimina quelle non modificate che non servono più, riporta le altre non modificate all'importo base, crea le mancanti. Le scadenze con `is_manually_modified` e quelle passate non si toccano.
3. Cambia importo di una scadenza: update di `recurrence_occurrences.amount`, il trigger aggiorna la riga di budget collegata.
4. Archivia: `archive_recurrence`. Notte: il cron registra i movimenti reali delle scadenze con `due_date <= oggi` (categoria salvata sulla ricorrenza, `category_id`), salvando `transaction_id` e `registered_at`.
5. **Rischio doppio conteggio**: `apply_recurrence` non guarda le righe `manual` già presenti sulla stessa voce e mese e i calcoli sommano tutte le righe: una riga manuale equivalente va tolta a mano.

**Previsioni di incasso** (`RevenueService`, `revenue_forecasts`: voce, mese di competenza, mese di incasso, `days`, `daily_rate`)
1. Ogni insert/update/delete ricalcola la riga `budget_entries` `revenue_driver` di voce+mese di incasso (somma `days × daily_rate`); mese chiuso = nessuna modifica.
2. Eliminare una previsione in un mese aperto toglie o ricalcola la riga di budget.

**Imposte e F24** (`TaxService`, pagine `/tax/*`)
1. Parametri per anno in `tax_parameters`; calcolo in `shared/` (`taxable-base`, `substitute-tax`, `advances-balance`, `installment-*`, `buildF24Calendar`). Le voci fiscali si riconoscono da `budget_items.tax_role`.
2. "Applica al budget" (pagina F24): `applyTaxEntries` chiama `replace_tax_entries` per ogni tratto di mesi aperti; sostituisce solo le righe `tax`.
3. Calendario: `f24_deadlines` si crea/aggiorna dal calcolo (non tocca scadenze pagate né con importo manuale).
4. "Pago": `PayF24Dialog` crea un movimento in `transactions` e lo collega con `f24_deadlines.transaction_id`.

**Export su Google Sheet** (`useCloseMonth`, pagina `/settings/export`)
1. Alla chiusura di un mese (o dal pulsante in Impostazioni > Export, con scelta dell'anno) il frontend rilegge i dati dell'anno, costruisce le tre schede con `lib/export-tables.ts` (cifre come numeri in euro, spese negative) e le invia a `POST /api/export`.
2. L'endpoint verifica l'utente, ottiene un token Google con l'account di servizio (`GOOGLE_SERVICE_ACCOUNT_JSON`, scope Drive in sola lettura e Sheets), cerca `Budget Planner <anno>` tra i file della cartella `GOOGLE_FOLDER_ID`, allarga o aggiunge le schede, le svuota e riscrive i valori.
3. Dopo la chiusura del mese l'export parte in background: se fallisce il mese resta chiuso e compare un avviso. Riaprire un mese non aggiorna il foglio: serve l'export manuale.

**Routine IA** (attiva, il 2 di ogni mese alle 07:00 UTC)
1. GET `/api/ai` -> `ai_context` + memoria dell'analisi precedente.
2. La routine produce l'analisi (testo in `docs/routine-ia.md`).
3. POST `/api/ai` -> validazione e upsert in `insights` per mese (`YYYY-MM` = ultimo mese chiuso).
4. La pagina `/cash-flow/ai-analysis` legge `insights` da Supabase e valida con `lib/analysis-payload.ts`.

## 7. Trabocchetti noti
- Vercel vede solo `api/` nella radice e compila ogni file in place: in `backend/api/*.ts` niente import da `../src/*.ts` (l'estensione `.ts` non si risolve), le variabili si leggono nel file.
- Le variabili Vercel valgono solo per i deploy successivi. Chiavi incollate senza a capo finale. Variabili: `docs/ambienti.md`.
- I file in `database/supabase/migrations` hanno le stesse versioni del DB vero: dopo `apply_migration` si rinomina il file con la versione restituita dal DB.
- `frontend/.env.local` punta al DB VERO. Per prove locali: Supabase locale (`npx supabase start` da `database/`, serve Docker) con un utente di prova, passando `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` come variabili d'ambiente; mai l'utente vero.
- Export: `GOOGLE_FOLDER_ID` è l'id della cartella che contiene **direttamente** il foglio (non di una cartella madre); il foglio `Budget Planner <anno>` va creato a mano ogni anno, perché l'account di servizio non può creare file nel Drive personale; la cartella va condivisa con l'email dell'account di servizio come Editor.
- Un solo DB per preview e produzione: ogni migrazione applicata vale subito per la produzione.
- Nessuna modifica al DB vero, commit, push, deploy o migrazione senza autorizzazione dell'utente.

## 8. Da completare
- Export Google Sheet: formattazione dei fogli da migliorare (oggi cifre grezze, senza intestazioni curate).
- Cron di Vercel: non previsto (`vercel.json` non ha `crons`). L'unico job è il `pg_cron` nel DB.
- Offline: parziale. Il service worker mette in cache solo l'app (shell, JS e CSS, tutte le pagine già all'installazione) e non tocca Supabase né `/api/`; `OfflineBanner` avvisa che offline si può consultare ma non salvare. Nessuna coda di scritture né cache dei dati.
