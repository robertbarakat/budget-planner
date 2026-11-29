# Schema del database

Aggiornato a ogni migrazione (vedi `database/CLAUDE.md`). Importi `numeric(12,2)`, date `date`.
**Tutti gli identificatori sono in inglese** (tabelle, colonne, enum e valori, vincoli, indici, policy). L'italiano sta solo nei dati (seed) e nei testi per l'utente: il frontend traduce i valori degli enum in etichette italiane. Glossario italiano -> inglese in `docs/specifica.md`, sezione 2.

## Classificazione (BP-13)
`categories` -> `budget_items` -> `macro_areas` (N:1 a ogni livello).

| Tabella | Colonne principali | Note |
|---|---|---|
| `macro_areas` | id, name, sort_order, archived, is_professional | `is_professional` (BP-155): `boolean not null default false`; marca la macro-area dei ricavi professionali, le cui entrate contano come incassi ai fini fiscali (nessun nome nel codice) |
| `budget_items` | id, macro_area_id, name, kind, sort_order, archived | `kind` (enum `budget_item_kind`: `income`, `expense`) obbligatorio, lo sceglie l'utente; FK macro-area `ON DELETE RESTRICT` |
| `categories` | id, budget_item_id, name, sort_order, archived | FK voce `ON DELETE RESTRICT` |

- Nome unico (senza distinguere maiuscole) tra gli elementi **non archiviati** di ogni tabella (indice univoco parziale `*_name_active_key`).
- Un elemento con dati collegati non si elimina: si archivia.

## Conti (BP-14)
| Tabella | Colonne principali | Note |
|---|---|---|
| `accounts` | id, name, sort_order, archived | nome unico tra i non archiviati |
| `opening_balances` | id, account_id, year, amount, source | `unique (account_id, year)`; FK conto `ON DELETE RESTRICT` |

`source` (enum `balance_source`): `manual` oppure `carried_over` dall'anno precedente. Il calcolo del riporto e i valori sono fuori ambito (epic 4).

## Movimenti (BP-15)
`transactions`: id, type (enum `transaction_type`: `expense`, `income`, `transfer`), transaction_date, amount, account_id, destination_account_id, category_id, budget_item_id, comment, tag.

- `amount > 0` sempre; il segno deriva dal tipo.
- Vincolo `transactions_type_consistency`: `transfer` = destinazione presente e diversa dall'origine, senza categoria né voce; `expense`/`income` = categoria e voce presenti, nessuna destinazione.
- La voce di budget è salvata sul movimento: riclassificare una categoria non cambia lo storico.
- Tutte le FK sono `ON DELETE RESTRICT`. Indici su data, conto, destinazione, categoria, voce.

## Righe di budget (BP-16)
`budget_entries`: id, budget_item_id, year, month (1–12), amount, source (enum `budget_entry_source`: `manual`, `revenue_driver`, `recurrence`, `tax`).

- Budget libero: nessun vincolo di sequenza tra anni e mesi.
- **Segno**: `amount >= 0` sempre (vincolo `budget_entries_amount_check`). Il segno non sta nell'importo: lo applica `shared/` in base al tipo della voce (`budget_items.kind`: `income` +, `expense` −), come per i movimenti, il cui segno deriva dal tipo. Lo stesso vale per `recurrences.base_amount` e `recurrence_occurrences.amount` (`>= 0`).
- **Unicità**: nessun vincolo unico su voce+anno+mese(+source). Più righe coesistono sulla stessa voce e mese anche con la stessa origine (il driver ricavi genera una riga per cliente e mese di incasso). Chi genera le righe (driver, ricorrenze, fiscale) le sostituisce da sé sui soli mesi non chiusi.
- FK voce `ON DELETE RESTRICT`; indice su (year, month, budget_item_id).

## Ricorrenze (BP-17)
| Tabella | Colonne principali | Note |
|---|---|---|
| `recurrences` | id, name, budget_item_id, account_id, base_amount, frequency, start_date, end_date, archived | `end_date >= start_date`; FK RESTRICT |
| `recurrence_occurrences` | id, recurrence_id, due_date, amount, budget_entry_id, transaction_id, registered_at | `unique (recurrence_id, due_date)`; importo indipendente dal base; FK RESTRICT |

`frequency` (enum `recurrence_frequency`): `monthly`, `bimonthly`, `quarterly`, `semiannual`, `annual`. L'elenco è un'assunzione (la specifica non lo definisce): da confermare nell'epic 7. Generazione delle scadenze e UI: epic 7.

## Mesi chiusi (BP-18)
`closed_months`: id, year, month (1–12), closed_at. `unique (year, month)`. Un mese è chiuso se esiste la riga; riaprirlo = eliminarla.

## Clienti e tariffe (BP-57)
| Tabella | Colonne principali | Note |
|---|---|---|
| `clients` | id, name, budget_item_id, collection_delay_months, sort_order, archived | ritardo d'incasso in mesi `>= 0`; nome unico tra i non archiviati; FK voce `ON DELETE RESTRICT` |
| `client_rates` | id, client_id, daily_rate, valid_from_year, valid_from_month | `unique (client_id, valid_from_year, valid_from_month)`; FK cliente `ON DELETE RESTRICT` |

- **Validità delle tariffe**: una tariffa vale dal mese `valid_from_*` fino al mese precedente alla successiva dello stesso cliente. Con un solo inizio per tariffa le validità non si sovrappongono; il vincolo unico impedisce due tariffe con lo stesso mese di inizio. I mesi passati mantengono la tariffa di allora.
- Il DB non distingue voci di entrata e di spesa: la voce del cliente (`budget_item_id`) è scelta dall'app.
- RLS e policy `<table>_owner` come le altre tabelle. Nessun cliente nella migrazione (i dati stanno nell'app).

## Giorni lavorati (BP-58)
`worked_days`: id, client_id, year, month (1–12), days (`numeric(5,2)`, da 0 a 31, anche frazioni di giornata). `unique (client_id, year, month)`; FK cliente `ON DELETE RESTRICT`; RLS come le altre. Si può inserire qualunque mese, anche futuro, senza righe precedenti.

## Funzioni (BP-60)
`public.replace_revenue_driver_entries(p_from_year, p_from_month, p_to_year, p_to_month, p_entries jsonb) returns table (deleted_count, inserted_count)`

- Cancella le righe di `budget_entries` con `source = 'revenue_driver'` nell'intervallo di mesi (estremi inclusi, anche a cavallo di due anni) e inserisce le righe passate in `p_entries` (array JSON di `{budget_item_id, year, month, amount}`), in un'unica transazione. Righe con altra origine non vengono toccate.
- Le righe passate devono cadere nell'intervallo (altrimenti errore `22023`), così una rigenerazione successiva non lascia doppioni. Mesi fuori da 1–12 o intervallo invertito: errore `22023`.
- Un errore a metà (es. voce inesistente) annulla tutto: i dati restano com'erano.
- `security invoker` (valgono le policy RLS), `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`.
- Il calcolo degli importi sta in `shared/` (`computeExpectedCollections`): qui solo la scrittura.

### `replace_tax_entries` (BP-107)
`public.replace_tax_entries(p_from_year, p_from_month, p_to_year, p_to_month, p_entries jsonb) returns table (deleted_count, inserted_count)`

- Come `replace_revenue_driver_entries`, ma per `source = 'tax'`: cancella le righe fiscali dell'intervallo di mesi (estremi inclusi, anche a cavallo di due anni) e inserisce quelle di `p_entries` (`{budget_item_id, year, month, amount}`) in un'unica transazione. Righe con altra origine (`manual`, `revenue_driver`, `recurrence`) e righe `tax` fuori intervallo non si toccano.
- Righe fuori intervallo, mesi fuori da 1–12, intervallo invertito, `p_entries` non array: errore `22023`. Un errore a metà (es. voce inesistente) annulla tutto.
- `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`. Il calcolo sta in `shared/`.
- Migrazione non applicata al progetto remoto (richiede conferma, vedi ticket).

### `reclassify_category_history` (BP-46)
`public.reclassify_category_history(p_category_id bigint, p_budget_item_id bigint, p_from_date date default null, p_to_date date default null) returns integer` (numero di movimenti aggiornati).

- Imposta `transactions.budget_item_id = p_budget_item_id` per i movimenti della categoria, in un'unica transazione. Intervallo di date opzionale sulla `transaction_date` (estremi inclusi; `null` = nessun limite da quel lato). I movimenti già sulla voce di destinazione non contano.
- Non sposta la categoria (`categories.budget_item_id` resta com'è: è una scrittura a parte) e non impone che la voce di destinazione sia quella della categoria. Tocca solo spese ed entrate, quindi `transactions_type_consistency` resta valido.
- Categoria o voce inesistenti (o non visibili per RLS): errore `23503`. Parametri null o intervallo invertito: errore `22023`.
- `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`.

### `register_due_recurrence_transactions` (BP-92)
`public.register_due_recurrence_transactions(p_today date) returns integer`: per ogni scadenza con `due_date <= p_today`, `registered_at` nullo, di una ricorrenza attiva, crea il movimento reale (importo della scadenza, conto e voce della ricorrenza, data della scadenza, tipo dalla voce, categoria = quella con lo stesso nome della ricorrenza, altrimenti la prima non archiviata della voce, commento = nome) e valorizza `transaction_id` e `registered_at`. Idempotente; salta le voci senza categorie attive; un movimento cancellato non si ricrea (`transaction_id` torna null, `registered_at` resta). Pianificata ogni giorno alle 00:05 UTC con `pg_cron` (job `register-due-recurrence-transactions`). Restituisce i movimenti creati.

### `import_transactions` (BP-124)
`public.import_transactions(p_transactions jsonb) returns table (inserted_count, expense_total, income_total, transfer_total)`: scrittura dell'import storico (specifica sez. 8), da eseguire **una sola volta**.

- `p_transactions`: array di `{type, transaction_date, amount, account, destination_account, category, budget_item, comment, tag}`. Conti, categorie e voci si cercano per nome (senza maiuscole né spazi ai lati) tra gli elementi non archiviati; non se ne creano (lo script di BP-122). La categoria deve appartenere alla voce indicata.
- Rifiuta di partire se `transactions` contiene già movimenti con data tra la prima e l'ultima dei movimenti passati (errore `55000`, tabella bloccata in `share row exclusive`; migrazione 20261119120000: prima chiedeva la tabella vuota). Input non valido (non array, tipo/importo/data non validi, importo <= 0): `22023` con la posizione del movimento; conto, categoria o voce inesistenti: `23503`; i vincoli della tabella (es. origine = destinazione) valgono come sempre. Un errore su qualunque riga annulla tutto.
- Restituisce movimenti inseriti e totali per tipo (somma degli importi, sempre positivi).
- `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated` e `service_role`.

### `apply_recurrence` (BP-85)
`public.apply_recurrence(p_recurrence_id bigint, p_due_dates date[]) returns integer` (numero di scadenze create).

- Per ogni data senza scadenza crea una riga di `budget_entries` (`source = 'recurrence'`, voce della ricorrenza, anno e mese della data, importo = `base_amount` com'è) e la scadenza in `recurrence_occurrences` collegata (`budget_entry_id`) con lo stesso importo.
- Idempotente: le scadenze già presenti per quella data, anche con importo modificato, non si toccano; le date duplicate nell'elenco valgono una volta.
- Date nulle o fuori dal periodo `start_date .. end_date`, elenco null, ricorrenza archiviata: errore `22023`; ricorrenza inesistente: `P0002`. Un errore a metà annulla tutto (unica transazione).
- Le date le calcola l'app (`generateRecurrenceDueDates` in `shared/`). `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`.

### Allineamento riga di budget e scadenza (BP-86)
Trigger su `recurrence_occurrences` (funzioni `sync_occurrence_budget_entry_amount`, `delete_occurrence_budget_entry`, `security invoker`):
- Modifica di `amount` di una scadenza: aggiorna `amount` della sola riga di `budget_entries` collegata (`budget_entry_id`). Le altre scadenze e `recurrences.base_amount` non vengono toccati. Un update che non cambia l'importo non scrive nulla.
- Cancellazione di una scadenza: cancella la sola riga collegata. Le scadenze senza riga collegata (`budget_entry_id` null) non danno errori.
- Il cambio di `due_date` non sposta la riga (fuori ambito).

### Rigenerazione e archiviazione delle ricorrenze (BP-87)
Scelta (proposta dal ticket, da confermare): le scadenze con importo modificato a mano si conservano sempre; le altre scadenze future si ricalcolano; le passate non cambiano mai. "Futura" = `due_date >= p_today` (la data di riferimento è un argomento, niente `now()`).

- `recurrence_occurrences.is_manually_modified boolean not null default false`: la imposta a `true` un trigger `BEFORE UPDATE` quando cambia `amount`. Le funzioni sotto lo disattivano per i propri aggiornamenti (impostazione locale alla transazione `app.recurrence_regenerating`).
- `public.regenerate_recurrence_occurrences(p_recurrence_id, p_due_dates date[], p_today date) returns table (deleted_count, updated_count, created_count)`: dopo che l'app ha aggiornato la ricorrenza (fine, periodicità, importo base) e ricalcolato le date, elimina le scadenze future non modificate non più nell'elenco, aggiorna all'importo base attuale quelle non modificate che restano, crea le mancanti con `apply_recurrence`. Le righe di budget seguono con i trigger di BP-86. Date prima di `p_today` ignorate; date fuori dal periodo, valori null, ricorrenza archiviata: errore `22023`; ricorrenza inesistente: `P0002`. Unica transazione.
- `public.archive_recurrence(p_recurrence_id, p_today) returns integer`: imposta `archived = true` ed elimina le scadenze future non modificate (con le righe di budget); le passate e le modificate a mano restano con le loro righe. Restituisce quante ne ha eliminate.
- `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`.

### `monthly_summary` e `ai_summary` (analisi dei risparmi con IA)
`public.monthly_summary(p_from date, p_to date)` restituisce una riga per mese, voce e categoria con `actual` (reale) e `planned` (previsto), più `kind`, `is_tax` (voce fiscale) e `is_closed` (mese chiuso). `public.ai_summary(p_from date, p_to date)` restituisce lo stesso riepilogo in JSON compatto: macro-area -> voce -> categoria, con le serie mensili `actual` e `planned` allineate all'elenco `months`.

- **Direzione naturale**: per una voce di spesa un'uscita conta + e un rimborso (entrata sulla stessa voce) conta -; per una voce di entrata il contrario. I trasferimenti non compaiono.
- **Periodo**: usare mesi interi. Con un mese a metà il reale conta solo i giorni nell'intervallo, mentre il previsto è quello dell'intero mese. Estremi invertiti o nulli: errore `22023`.
- **Categoria**: la riga ha la categoria del movimento o della riga di budget; se manca, `category` è `null` (nel JSON "(senza categoria)"). Categorie senza importi nel periodo non compaiono.
- **Nessun dato personale**: solo nomi di macro-aree, voci e categorie e importi; mai descrizioni, conti o IBAN.
- `security invoker` (valgono le policy RLS), `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`.
- Dimensione e tempi sui dati attuali (2025-2026): circa 38.000 caratteri di JSON (circa 11.000 token), 117 serie, 45 ms.

### `ai_context` (contesto per il consulente IA)
`public.ai_context(p_today date default null) returns jsonb`: sola lettura (`stable`, `security invoker`, `search_path` vuoto; `execute` revocato a `public` e `anon`, concesso ad `authenticated`). Riusa `monthly_summary`. Un unico JSON sotto i 45.000 caratteri (se lo supera riduce prima le note per voce, poi i movimenti grandi: `detail_level` 0, 1 o 2). I campi a zero, nulli o vuoti non si mandano: un campo assente vale 0, falso o vuoto (`jsonb_strip_nulls`).
- **Anno e periodo**: l'anno è quello dell'ultimo mese chiuso (`closed_months`, il più recente); `period_actual` va da gennaio a quel mese. Senza mesi chiusi restituisce solo `last_closed_month = null`. I mesi non chiusi prima dell'ultimo chiuso sono in `unclosed_gaps`.
- **Reale e previsto separati**: per ogni voce `actual_ytd` (reale dei mesi chiusi), `planned_ytd` (previsto degli stessi mesi), `partial_actual_open` (reale già registrato nei mesi aperti), `planned_open` (previsto dei mesi aperti) e `projection_year_end = actual_ytd + planned_open`. Totali per macro-area e tipo (spesa/entrata).
- **Stesso periodo**: `prior` = fino a due anni precedenti con movimenti, con `same_period` (stessi mesi dell'anno corrente) e `full_year`. Mai periodi di lunghezza diversa.
- **Categorie**: dentro ogni voce non fiscale con almeno due categorie con importi, `categories` (ordinate per reale): per ognuna `actual_ytd`, `partial_actual_open` e `prior[].same_period` (reale degli stessi mesi degli anni precedenti). Il previsto non esiste per categoria e il campo `category_planned` lo dichiara. Il dettaglio sparisce al livello di riduzione 2.
- **Descrizioni**: per voce le tre note più pesanti (`top_notes`, testo in minuscolo, max 40 caratteri); `large_transactions`: 25 spese e 8 entrate più grandi del periodo, 10 spese dell'anno prima nello stesso periodo, con data, categoria e commento (max 120 caratteri).
- **`expected_income`**: righe di budget di entrata nei mesi aperti, con `status = in_attesa` (previsione, non "mancante").
- **`recurrences`**: ricorrenze non archiviate e non scadute, con prossima scadenza, residuo (numero e importo delle scadenze non ancora registrate da oggi), ultima scadenza, `open_ended` se senza `end_date`.
- **`fiscal`**: parametri dell'anno, incassi professionali (reale, proiezione, anni prima), scadenze F24 ancora da pagare (`f24_unpaid`, da gennaio dell'anno a dicembre dell'anno dopo, max 30) e un totale di quelle già pagate (`f24_paid`: numero e importo), rateizzazioni con rate residue.
- **`cash`**: saldo iniziale dell'anno, cassa a fine ultimo mese chiuso (iniziale + flussi reali), flusso previsto dei mesi aperti, cassa prevista a fine anno.
- `ai_summary` resta nel database ma non è più usata dall'endpoint.

## Analisi IA mensile (`insights`)
`insights`: month (date, chiave primaria, primo giorno del mese analizzato), payload (jsonb), memory (jsonb, default `{}`), created_at, updated_at. Una riga per mese analizzato (l'ultimo mese chiuso), scritta dalla routine IA il 2 di ogni mese tramite l'endpoint `backend/api/ai.ts`. La chiave è passata da `year` a `month` (la migrazione si ferma se la tabella contiene righe).

- `month` è il primo giorno del mese (`check`). `payload` è un oggetto JSON di al massimo 128 KB (`check`) e `memory` di al massimo 32 KB (`check`).
- `payload` (mostrato all'utente): `{ summary, items: [{ budget_item_id, title, detail, nature, amount_ytd, annual_saving }], income_ideas: [{ title, detail }], tax_flags: [{ title, detail }] }` (riepilogo fino a 3.000 caratteri, `detail` fino a 1.500, fino a 25 voci). `nature`: `blocked` (impegno già preso: non aggiungerne altri), `contract` (dipende da un contratto: valuta se cambiarlo), `reducible` (tagliabile), `extraordinary` (una tantum), `ok`. `amount_ytd` è il reale gennaio..mese analizzato; `annual_saving` il risparmio annuo stimato o `null`. `income_ideas` sono spunti generali sulle entrate; `tax_flags` sono segnalazioni da confermare col commercialista.
- `memory` (dossier per il mese dopo): `{ summary (fino a 3.000 caratteri), follow_ups: [testo], watch: [{ budget_item_id, note }] }`.
- RLS e policy `insights_owner` come le altre tabelle; `anon` senza privilegi.
- Endpoint `api/ai.ts` (autenticato con `AI_ROUTINE_KEY`, header `Authorization: Bearer`):
  - `GET` (o `?view=context`): `{ context: ai_context(oggi), previous: { month, memory } | null }`.
  - `GET ?view=latest`: l'ultima analisi; `GET ?view=history`: le ultime 24.
  - `POST`: salva l'analisi. Validazione rigida (campi sconosciuti, tipi, lunghezze e liste massime); `month` deve essere `YYYY-MM` e coincidere con l'ultimo mese chiuso; ogni `budget_item_id` (nelle voci e in `memory.watch`) deve esistere in `budget_items`, altrimenti 400 e niente viene salvato. Upsert sul mese.
  - Usa la chiave di servizio ma legge solo `ai_context`, `insights` e gli id di `budget_items`, e scrive solo `insights`. Corpo massimo 160 KB.
- Variabili d'ambiente (Vercel): `AI_ROUTINE_KEY` (almeno 32 caratteri), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

## Parametri fiscali (BP-98)
`tax_parameters`: id, year, profitability_coefficient, inps_rate, substitute_tax_rate, is_startup, has_other_pension_coverage, activity_start_year, first/second_advance_due_date, first/second_advance_method (`historic`/`forecast`), first/second_advance_percent (default 50 e 50, li decide l'utente).

`budget_items.tax_role` (enum `tax_role`: `substitute_tax`, `inps`, `substitute_tax_interest`, `inps_interest`, nullable, unico per valore): marca le 4 voci fiscali. "Pago" nel Calendario F24 crea i movimenti (capitale per riga collegato alla scadenza, interessi per tributo) e "Applica al budget" scrive le righe `tax` su queste voci.

- `unique (year)`: una riga per anno. Percentuali in punti percentuali (`26.07` = 26,07%), `numeric(5,2)`, da 0 a 100 (`check`).
- `is_startup` e `has_other_pension_coverage` `not null default false`; `activity_start_year` tra 2000 e 2100 e non successivo a `year`.
- Nessun valore nella migrazione: i valori arrivano dall'app dopo la verifica con il commercialista (BP-97).
- Acconti (BP-110): `first_advance_due_date` (vale anche per il saldo dell'anno prima) e `second_advance_due_date`, facoltative; `first_advance_method` (default `historic`) e `second_advance_method` (default `forecast`), enum `advance_method`: `historic` = importo dell'acconto pagato l'anno prima, `forecast` = calcolo sugli incassi reali del periodo.
- RLS e policy `tax_parameters_owner` come le altre tabelle.

## Rateizzazioni (BP-99)
| Tabella | Colonne principali | Note |
|---|---|---|
| `installment_plans` | id, description, total_amount, tax_type, reference_year, archived | `total_amount > 0`; `description` non vuota |
| `installments` | id, plan_id, number, due_date, amount | `unique (plan_id, number)`; `number >= 1`; `amount > 0`; FK `plan_id` `ON DELETE RESTRICT` |

- Gli interessi non sono memorizzati: si calcolano come somma delle rate − `total_amount`.
- Enum `tax_type` (valori controllati, scelti qui perché il ticket li lasciava "da definire"): `substitute_tax`, `substitute_tax_advance`, `substitute_tax_balance`, `inps`, `inps_advance`, `inps_balance`. Lo stesso tipo serve al calendario F24 (BP-100). Da rivedere se il commercialista indica altre voci.
- RLS e policy `<table>_owner` come le altre tabelle.

## Calendario F24 (BP-100)
`f24_deadlines`: id, reference_year, tax_type, due_date, amount, transaction_id, installment_id.

- `tax_type` è l'enum di BP-99 (un tributo non previsto è rifiutato). `unique (reference_year, tax_type, due_date)`; `amount > 0`.
- `transaction_id` (il versamento reale) e `installment_id` (rata collegata) sono facoltativi; FK `ON DELETE RESTRICT` e indici sulle due FK: un movimento o una rata collegati a una scadenza non si eliminano.
- `transaction_id` è unico (indice parziale `f24_deadlines_transaction_key`, BP-113): un movimento non si collega a due scadenze.
- `is_amount_manual` (BP-111): `boolean not null default false`; `true` se l'importo è stato modificato a mano: il ricalcolo del calendario non lo sovrascrive.
- RLS e policy `f24_deadlines_owner` come le altre tabelle. Il calcolo degli importi non è in questa tabella.

## Sicurezza: RLS a utente unico (BP-19)
- RLS attiva su tutte le tabelle; una policy `<table>_owner` per `authenticated` (lettura e scrittura, purché `auth.uid()` esista).
- `anon`: privilegi revocati e nessuna policy, quindi nessun accesso.
- Il signup è disattivato (docs/auth.md): l'unico utente è il proprietario.
- Ogni nuova tabella deve abilitare RLS e aggiungere la policy nella propria migrazione.

## Seed (BP-20)
`database/supabase/seed.sql`: 3 conti, 4 macro-aree (tra cui "Ricavi professionali", con `is_professional = true`, BP-157), 6 voci e 7 categorie di partenza (dagli esempi della specifica). Ripetibile (inserisce solo ciò che manca, per nome tra i non archiviati). Nessun saldo iniziale. I nomi delle macro-aree sono provvisori: da rivedere prima del primo uso. Il seed gira in locale con `supabase db reset`; non è applicato al progetto remoto.

## Test (BP-22)
Test pgTAP in `database/supabase/tests/`, eseguiti con `npx supabase test db` (vedi `database/README.md`).

## Rename in inglese (BP-152)
La migrazione `20261107110000_rename_schema_to_english.sql` ha rinominato tabelle, colonne, enum e valori, vincoli, indici, policy e sequenze create con nomi italiani nelle migrazioni BP-13…BP-19 (che restano invariate come storia).
