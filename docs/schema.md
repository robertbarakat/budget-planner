# Schema del database

Dettaglio di riferimento, allineato alle 54 migrazioni in `database/supabase/migrations`. Si aggiorna a ogni migrazione (regole in `database/CLAUDE.md`). La mappa generale sta in `docs/architettura.md`; qui solo il dettaglio.
Importi `numeric(12,2)` (salvo dove indicato), date `date`. **Tutti gli identificatori sono in inglese**; l'italiano sta solo nei dati (seed) e nei testi per l'utente (il frontend traduce gli enum). Glossario italiano -> inglese in `docs/specifica.md`, sezione 2.

Tabelle (19): `macro_areas`, `budget_items`, `categories`, `clients`, `accounts`, `opening_balances`, `transactions`, `budget_entries`, `recurrences`, `recurrence_occurrences`, `closed_months`, `revenue_forecasts`, `tax_parameters`, `installment_plans`, `installments`, `installment_lines`, `f24_deadlines`, `tax_credits`, `insights`.

## Classificazione
`categories` -> `budget_items` -> `macro_areas` (N:1 a ogni livello). FK sempre `ON DELETE RESTRICT`.

| Tabella | Colonne principali | Note |
|---|---|---|
| `macro_areas` | id, name, sort_order, archived, is_professional | `is_professional boolean not null default false`: marca la macro-area dei ricavi professionali (incassi ai fini fiscali; nessun nome nel codice). Le sue voci sono i "clienti" dell'app |
| `budget_items` | id, macro_area_id, name, kind, sort_order, archived, tax_role | `kind` (enum `budget_item_kind`: `income`, `expense`) obbligatorio e senza default; `tax_role` (enum `tax_role`: `substitute_tax`, `inps`, `substitute_tax_interest`, `inps_interest`) nullable, unico per valore (indice parziale `budget_items_tax_role_key`): marca le 4 voci fiscali |
| `categories` | id, budget_item_id, name, sort_order, archived | |

- Nome unico (senza distinguere maiuscole) tra gli elementi **non archiviati** di ogni tabella (indice univoco parziale `*_name_active_key`).
- Un elemento con dati collegati non si elimina: si archivia.

## Clienti
`clients`: budget_item_id (**chiave primaria**, FK voce `ON DELETE RESTRICT`), legal_name, vat_number, tax_code, email, phone, address, notes, usual_daily_rate (`numeric(10,2) >= 0`), active_until (fine contratto), created_at. Tutti facoltativi.

È la scheda del cliente: il nome e l'archiviazione stanno sulla voce. La migrazione ha creato la scheda vuota per le voci professionali di entrata esistenti; una voce creata dopo da «Voci e categorie» non ce l'ha finché non si salvano i dati (upsert).

## Conti
| Tabella | Colonne principali | Note |
|---|---|---|
| `accounts` | id, name, sort_order, archived | nome unico tra i non archiviati |
| `opening_balances` | id, account_id, year, amount, source | `unique (account_id, year)` |

`source` (enum `balance_source`): `manual` oppure `carried_over` (riporto dell'anno prima, calcolato in `shared/`).

## Movimenti
`transactions`: id, type (enum `transaction_type`: `expense`, `income`, `transfer`), transaction_date, amount, account_id, destination_account_id, category_id, budget_item_id, comment, tag.

- `amount > 0` sempre; il segno deriva dal tipo.
- Vincolo `transactions_type_consistency`: `transfer` = destinazione presente e diversa dall'origine, senza categoria né voce; `expense`/`income` = categoria e voce presenti, nessuna destinazione.
- La voce di budget è salvata sul movimento, ma deve essere quella della categoria: la coppia (`category_id`, `budget_item_id`) è vincolata a `categories (id, budget_item_id)` con `on update cascade` (`transactions_category_item_fkey`). Spostando la categoria (`move_category`) la segue anche lo storico.
- Tutte le FK `ON DELETE RESTRICT`. Indici su data, conto, destinazione, categoria, voce.

## Righe di budget
`budget_entries`: id, budget_item_id, category_id, year, month (1-12), amount, source (enum `budget_entry_source`: `manual`, `revenue_driver`, `recurrence`, `tax`).

- `category_id`: nullable (indice `budget_entries_category_idx`). Con categoria = budget per categoria (luce, acqua...); senza = riga di voce. La coppia (`category_id`, `budget_item_id`) è vincolata a `categories (id, budget_item_id)` con `on update cascade on delete restrict` (`budget_entries_category_item_fkey`): una categoria di un'altra voce è impossibile; senza categoria il vincolo non si applica.
- **Segno**: `amount >= 0` (`budget_entries_amount_check`). Il segno lo applica `shared/` in base a `budget_items.kind` (`income` +, `expense` -). Stesso per `recurrences.base_amount` e `recurrence_occurrences.amount` (`>= 0`).
- **Unicità**: nessun vincolo unico su voce+anno+mese(+source). Più righe coesistono sulla stessa voce e mese e i calcoli le sommano tutte: chi genera righe (previsioni di incasso, ricorrenze, fiscale) non controlla le righe manuali già presenti, quindi c'è rischio di doppio conteggio.
- Budget libero: nessun vincolo di sequenza tra anni e mesi. FK voce `ON DELETE RESTRICT`; indice su (year, month, budget_item_id).

## Ricorrenze
| Tabella | Colonne principali | Note |
|---|---|---|
| `recurrences` | id, name, budget_item_id, category_id, account_id, base_amount, frequency, start_date, end_date, archived | `end_date >= start_date`; FK RESTRICT |
| `recurrence_occurrences` | id, recurrence_id, due_date, amount, budget_entry_id, transaction_id, registered_at, is_manually_modified | `unique (recurrence_id, due_date)`; importo indipendente dal base; FK RESTRICT (`transaction_id`: `ON DELETE SET NULL`); indice parziale `recurrence_occurrences_unregistered_idx` su `due_date` dove `registered_at is null` |

`category_id` `not null`; la coppia (`category_id`, `budget_item_id`) è vincolata a `categories (id, budget_item_id)` con `on update cascade` (`recurrences_category_item_fkey`): una categoria di un'altra voce è impossibile e, spostando la categoria, la ricorrenza la segue. Trigger `recurrences_sync_classification` (cambio di voce o categoria: le scadenze non ancora registrate seguono) e `categories_prevent_archiving` (una categoria con una ricorrenza in corso non si archivia). Lo stesso vale per voce e macro-area: `budget_items_prevent_archiving` e `macro_areas_prevent_archiving`. Al contrario, `recurrences_prevent_archived_target` impedisce di creare, ripristinare o prolungare una ricorrenza sotto un elemento archiviato.

`frequency` (enum `recurrence_frequency`): `monthly`, `bimonthly`, `quarterly`, `semiannual`, `annual`.
`is_manually_modified boolean not null default false`: la imposta il trigger `recurrence_occurrences_flag_modified` quando cambia `amount`.

Trigger su `recurrence_occurrences` (funzioni `security invoker`):
- `recurrence_occurrences_flag_modified` (`BEFORE UPDATE OF amount`, `flag_manually_modified_occurrence`): imposta `is_manually_modified = true`; le funzioni di rigenerazione lo disattivano per i propri aggiornamenti (impostazione locale alla transazione `app.recurrence_regenerating`).
- `recurrence_occurrences_sync_amount` (`AFTER UPDATE OF amount`, solo se l'importo cambia, `sync_occurrence_budget_entry_amount`): aggiorna `amount` della sola riga `budget_entries` collegata. Le altre scadenze e `base_amount` non si toccano.
- `recurrence_occurrences_delete_entry` (`AFTER DELETE`, `delete_occurrence_budget_entry`): cancella la sola riga collegata; senza riga collegata (`budget_entry_id` null) non dà errori.
- Il cambio di `due_date` non sposta la riga di budget.

Le scadenze modificate a mano non si ricalcolano mai; le passate non cambiano mai. "Futura" = `due_date >= p_today` (la data è un argomento, niente `now()`).

## Mesi chiusi
`closed_months`: id, year, month (1-12), closed_at. `unique (year, month)`. Un mese è chiuso se esiste la riga; riaprirlo = eliminarla (non ripristina le previsioni di incasso eliminate alla chiusura).

Chiudere un mese non cancella le previsioni di incasso. La chiusura con previsioni ancora aperte passa da `close_month_and_move`.

## Previsioni di incasso
`revenue_forecasts`: id, budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate, created_at, transaction_id, lost_at, request_id (chiave della finestra «Nuovo incasso previsto», unica: ripetere l'invio dopo una risposta persa non crea una seconda riga).

- `budget_item_id`: FK voce `ON DELETE RESTRICT`; il "cliente" è una voce di budget della macro-area `is_professional` (nessuna anagrafica separata). Più righe per lo stesso cliente e mese sono ammesse.
- Competenza = `work_year`/`work_month` (giorni fatturati); incasso = `collection_year`/`collection_month`. Anni 2000-2100, mesi 1-12 (`check`). `days numeric(5,2)` con `0 < days <= 31`; `daily_rate numeric(10,2) >= 0`.
- `transaction_id`: FK movimento `ON DELETE SET NULL`, unico (indice parziale `revenue_forecasts_transaction_key`: un movimento copre una sola previsione). Pieno = incassata.
- `lost_at`: valorizzato = **inevasa**; vincolo `revenue_forecasts_lost_not_collected` (mai insieme a `transaction_id`). Aperta = `transaction_id` e `lost_at` vuoti. `sync_revenue_forecast_entry` esclude le inevase dalla somma (sui mesi chiusi non fa nulla, come prima).
- Trigger `revenue_forecasts_guard` (`BEFORE INSERT OR UPDATE OR DELETE`, `guard_revenue_forecast`, errori `22023`): una previsione incassata non si modifica né si elimina (si può solo togliere l'aggancio); l'aggancio è a un'entrata della stessa voce, in qualunque mese; una previsione aperta non si sposta in un mese chiuso (inserirla direttamente in un mese chiuso il DB lo permette, l'app no).
- Trigger `transactions_sync_forecasts` (`AFTER UPDATE OF type, budget_item_id` su `transactions`): se il movimento non è più un'entrata di quella voce l'aggancio si toglie. L'incasso non cambia mai il mese previsto né la riga di budget.
- Trigger `revenue_forecasts_leave_closed_month` (`remove_forecast_from_closed_month`): una previsione aperta spostata via da un mese chiuso esce dalla riga `revenue_driver` di quel mese.
- Trigger `categories_prevent_moving_collected` (`BEFORE UPDATE OF budget_item_id` su `categories`): una categoria con movimenti agganciati non si sposta (`22023`), quindi anche `move_category` la rifiuta.
- Trigger `budget_items_prevent_archiving_forecasts` e `macro_areas_prevent_archiving_forecasts`: con previsioni aperte non si archivia (`23503`).
- Indice `revenue_forecasts_item_collection_idx` su (budget_item_id, collection_year, collection_month).
- Trigger `revenue_forecasts_sync` (`AFTER INSERT OR UPDATE OR DELETE`, per riga, `revenue_forecasts_sync_trigger`): ricalcola la riga di budget della voce e del mese di incasso (vecchio e nuovo se cambiano). `sync_revenue_forecast_entry(p_item, p_year, p_month)`: **se il mese è chiuso non fa nulla**; altrimenti cancella la riga `budget_entries` con `source = 'revenue_driver'` di quella voce e mese e ne inserisce una con `round(sum(days * daily_rate), 2)` dalle previsioni di quel mese di incasso (nessuna riga se la somma è 0 o non ci sono previsioni). Eliminare una previsione in un mese aperto toglie o ricalcola quindi anche la riga di budget.
- `sync_revenue_forecast_entry`: `security invoker`, `search_path` vuoto, `execute` revocato a `public` e `anon`, concesso ad `authenticated`.

## Parametri fiscali
`tax_parameters`: id, year, profitability_coefficient, inps_rate, substitute_tax_rate, is_startup, has_other_pension_coverage, activity_start_year, first_advance_due_date, second_advance_due_date, first_advance_method, second_advance_method, substitute_tax_first_advance_percent, substitute_tax_second_advance_percent, inps_first_advance_percent, inps_second_advance_percent, created_at.

- `unique (year)`. Percentuali in punti percentuali (`26.07` = 26,07%), `numeric(5,2)`, da 0 a 100 (`check`).
- `is_startup` e `has_other_pension_coverage` `not null default false`; `activity_start_year` tra 2000 e 2100 e non successivo a `year`.
- `first_advance_due_date` (vale anche per il saldo dell'anno prima) e `second_advance_due_date`: facoltative, la prima precede la seconda (`tax_parameters_advance_dates_check`).
- `first_advance_method` (default `historic`) e `second_advance_method` (default `forecast`), enum `advance_method`: `historic` = importo dell'acconto pagato l'anno prima, `forecast` = percentuale cumulata del dovuto stimato a fine anno, meno quanto è già previsto (specifica §7).
- Le quattro percentuali `…_advance_percent`: `numeric(5,2) not null default 50`, da 0 a 100, impostate dall'utente, distinte per imposta e INPS.
- Nessun valore nella migrazione: i valori arrivano dall'app dopo la verifica con il commercialista (regole fiscali da confermare).

`budget_items.tax_role` (vedi Classificazione): "Pago" nel Calendario F24 crea i movimenti (capitale per riga collegato alla scadenza, interessi per tributo); le righe `tax` di queste voci le scrive da sola `sync_taxes`.

## Rateizzazioni
| Tabella | Colonne principali | Note |
|---|---|---|
| `installment_plans` | id, description, total_amount, tax_type, reference_year, archived | `total_amount > 0`; `description` non vuota |
| `installments` | id, plan_id, number, due_date, amount, tax_type, reference_year, principal, interest | `unique (plan_id, number, tax_type, reference_year)`; `number >= 1`; `amount > 0`; `principal >= 0`; `interest >= 0` default 0; FK `plan_id` `ON DELETE RESTRICT` |
| `installment_lines` | id, plan_id, tax_type, reference_year, quota, last_number, total_amount, replaced_manual_amount | FK `plan_id` **`ON DELETE CASCADE`**; `quota > 0`; `last_number >= 1` o null; indice `installment_lines_plan_idx` |

- Ogni rata è una riga per tributo e anno: capitale (`principal`) + interessi (`interest`), con `amount` totale della riga.
- `installment_lines` è la definizione del piano: per ogni tributo/anno la quota e l'ultima rata in cui si paga (`last_number`; null = fino alla fine del piano; dopo, né capitale né interessi).
- `total_amount`: capitale intero rateizzato da «Rateizza» (null nei piani scritti a quote); `replaced_manual_amount`: importo a mano dell'F24 intero, rimesso se si annulla.
- Enum `tax_type`: `substitute_tax`, `substitute_tax_advance`, `substitute_tax_balance`, `inps`, `inps_advance`, `inps_balance` (usato anche da `f24_deadlines`). Da rivedere se il commercialista indica altre voci.

## Calendario F24
`f24_deadlines`: id, reference_year, tax_type, due_date, amount, transaction_id, installment_id, is_amount_manual, advance_position, created_at.
- `amount`: maggiore di zero, oppure zero su un importo intero non versato (scritto a mano: niente da versare).
- `advance_position` (1 o 2, solo acconti non a rate): primo o secondo acconto. La mette il trigger `f24_deadlines_set_advance_position` all'inserimento dalle date dei parametri; poi il riconoscimento non dipende più dalla data.
- Unicità: `f24_deadlines_single_key` (anno, tributo, data, solo scadenze intere), `f24_deadlines_advance_key` (anno, tributo, posizione), `f24_deadlines_installment_key` (una scadenza per rata).

- `unique (reference_year, tax_type, due_date)`; `amount > 0`.
- `transaction_id` (versamento reale) e `installment_id` (rata collegata): facoltativi, FK `ON DELETE RESTRICT`; indice su `installment_id`; `transaction_id` unico (indice parziale `f24_deadlines_transaction_key`: un movimento non si collega a due scadenze).
- `is_amount_manual boolean not null default false`: `true` se l'importo è stato modificato a mano; il ricalcolo del calendario non lo sovrascrive.

## Credito dall'anno prima (`tax_credits`)
id, year (anno in cui si usa), tax (enum `credit_tax`: `substitute_tax`, `inps`), manual_amount (null = dal calcolo), first_amount, second_amount (quanto scalato dal primo e dal secondo acconto), created_at. Una riga per anno e tributo. Il credito calcolato non è salvato.

## Analisi IA mensile (`insights`)
`insights`: month (date, chiave primaria, primo giorno del mese analizzato), payload (jsonb), memory (jsonb, default `{}`), created_at, updated_at. Una riga per l'ultimo mese chiuso, scritta tramite `api/ai` (vedi `docs/routine-ia.md` e `docs/architettura.md` per endpoint e routine).

- Vincoli: `month` = primo del mese; `payload` e `memory` oggetti JSON; `payload` <= 128 KB, `memory` <= 32 KB (`pg_column_size`).
- `payload` (mostrato all'utente): `{ summary, items: [{ budget_item_id, title, detail, nature, amount_ytd, annual_saving }], income_ideas: [{ title, detail }], tax_flags: [{ title, detail }] }`. `nature`: `blocked`, `contract`, `reducible`, `extraordinary`, `ok`. `memory` (dossier per il mese dopo): `{ summary, follow_ups: [testo], watch: [{ budget_item_id, note }] }`. Forma e lunghezze sono controllate dall'endpoint, non dal DB.

## Funzioni
Formato: firma, cosa fa, cosa NON fa, errori, sicurezza. **Sicurezza comune** (salvo eccezioni indicate): `security invoker` (valgono le policy RLS), `search_path` vuoto, `execute` revocato a `public` e `anon`, concesso ad `authenticated`. Le funzioni di scrittura girano in un'unica transazione: un errore a metà annulla tutto.

### `create_client`
`public.create_client(p_name text, p_usual_daily_rate numeric default null, p_active_until date default null) returns bigint` (id della voce)
- **Fa**: crea voce di entrata nella prima macro-area professionale attiva, categoria con lo stesso nome e scheda, in una transazione.
- **Errori** (`22023`, messaggio per l'utente): nome vuoto, nome già usato da una voce o categoria, nessuna macro-area professionale.

### `rename_client_category` (trigger)
- **Fa**: dopo il cambio nome di una voce di entrata professionale, rinomina nella stessa transazione la sua categoria con lo stesso nome. Se il nome è già di un'altra categoria attiva fallisce tutto (`23505`).

### `collect_revenue`
`public.collect_revenue(p_date date, p_account bigint, p_category bigint, p_items jsonb) returns bigint[]` (id dei movimenti)
- **Fa**: per ogni elemento `{id, amount, comment}` di `p_items` crea **un** movimento di entrata, lo aggancia alla previsione (il mese previsto non cambia). Tutto in una transazione; un secondo invio delle stesse previsioni è rifiutato.
- **Errori** (`22023`): lista vuota, con doppioni, id inesistenti, già incassate o inevase; clienti diversi; un importo <= 0; categoria di un'altra voce; data, conto o categoria mancanti.

### `link_revenue_forecast`
`public.link_revenue_forecast(p_id bigint, p_transaction bigint) returns void`
- **Fa**: aggancia una previsione aperta a un'entrata già registrata dello stesso cliente e non ancora agganciata. Non crea movimenti. Controlli sulla previsione in `lock_open_forecasts`, usata anche da `collect_revenue`.

### `close_month_and_move`
`public.close_month_and_move(p_year int, p_month int, p_moves jsonb) returns void`
- **Fa**: sposta le previsioni indicate (`[{id, year, month}]`) e poi chiude il mese (se già chiuso prosegue), tutto o niente.
- **Errori** (`22023`): previsione non aperta o non di quel mese, destinazione chiusa.

### Tasse automatiche
Tutte `security invoker`, solo `authenticated`; ognuna è una sola transazione, tutto o niente.
- `tax_snapshot()`: in una lettura coerente parametri, scadenze, rate, crediti, mesi chiusi, incassi, previsioni, righe `tax` e `version` (md5 dei dati).
- `sync_taxes(p_version, p_changes, p_years, p_entries)`: crea, aggiorna e toglie scadenze F24 e riscrive le righe `tax` dei mesi aperti. Se i dati sono cambiati dopo la lettura: `40001` e l'app rilegge. Rifiuta (`22023`) scadenze versate, a mano, rate, mesi chiusi.
- `save_installment_plan(p_plan_id, p_description, p_lines, p_rows)`: crea o modifica una rateizzazione con le sue scadenze e toglie l'importo intero non versato. Le rate versate non cambiano; la somma dei capitali deve tornare.
- `edit_installment_rate(p_rows)`: capitale e interessi di una rata non versata; seguono scadenza e totali. `installments.is_principal_manual` e `is_interest_manual`: scritti a mano, il ricalcolo non li tocca.
- `cancel_installment_plan(p_plan_id)`: solo senza rate versate; tornano gli importi interi, quelli a mano com'erano.
- `pay_f24(p_deadline_ids, p_date, p_account_id, p_comment, p_movements)`: movimenti e collegamento; rifiuta se già versato o se l'importo è cambiato.

### `replace_tax_entries` (non più usata dall'app)
`public.replace_tax_entries(p_from_year int, p_from_month int, p_to_year int, p_to_month int, p_entries jsonb) returns table (deleted_count, inserted_count)`
- **Fa**: cancella le righe `budget_entries` con `source = 'tax'` nell'intervallo di mesi (estremi inclusi, anche a cavallo di due anni) e inserisce quelle di `p_entries` (array di `{budget_item_id, year, month, amount}`).
- **NON fa**: non tocca righe con altra origine né righe `tax` fuori intervallo; non calcola gli importi (stanno in `shared/`); non esclude i mesi chiusi (l'intervallo lo sceglie il chiamante).
- **Errori**: mesi fuori da 1-12, intervallo invertito, `p_entries` non array, righe fuori intervallo: `22023`; voce inesistente: `23503`.

### `apply_tax_credit`
- **Argomenti**: `p_year`, `p_tax`, `p_first`, `p_second`, `p_deadlines` (`[{due_date, amount}]`).
- **Fa**: salva quanto è scalato e allinea, in un solo passaggio, le scadenze F24 di acconto non versate, non scritte a mano e non a rate. Rifiuta se l'F24 da cambiare è già versato.

### `move_category`
`public.move_category(p_category_id bigint, p_budget_item_id bigint) returns void`
- **Fa**: sposta la categoria (in fondo alla voce di destinazione); le sue ricorrenze, righe di budget e movimenti la seguono in cascata (vincoli `*_category_item_fkey`).
- **NON fa**: le righe di budget della voce senza categoria restano dove sono.
- **Errori**: parametri null, voce di tipo diverso o archiviata, ultima categoria attiva di una voce fiscale: `22023`; categoria o voce inesistenti: `23503`.

### `register_due_recurrence_transactions`
`public.register_due_recurrence_transactions(p_today date) returns integer` (movimenti creati)
- **Fa**: per ogni scadenza con `due_date <= p_today`, `registered_at` nullo, di una ricorrenza non archiviata, crea il movimento reale (importo della scadenza, conto e voce della ricorrenza, data della scadenza, tipo dalla voce, commento = nome ricorrenza, categoria = quella salvata sulla ricorrenza) e valorizza `transaction_id` e `registered_at`. Idempotente; recupera i giorni saltati.
- **NON fa**: un movimento cancellato non si ricrea (`transaction_id` torna null, `registered_at` resta).
- **Errori**: `p_today` null: `22023`.
- **Sicurezza**: `security invoker`, `search_path` vuoto, `execute` revocato a `public` e `anon`; `authenticated` e `service_role` lo hanno dai privilegi predefiniti di Supabase (nessun grant esplicito nella migrazione). Job `pg_cron` `register-due-recurrence-transactions`, `5 0 * * *` (00:05 UTC), esegue `register_due_recurrence_transactions(current_date)` (estensione `pg_cron` nello schema `pg_catalog`).

### `import_transactions`
`public.import_transactions(p_transactions jsonb) returns table (inserted_count, expense_total, income_total, transfer_total)`
- **Fa**: scrive l'import storico (specifica sez. 8): array di `{type, transaction_date, amount, account, destination_account, category, budget_item, comment, tag}`. Conti, categorie e voci si cercano per nome (senza maiuscole né spazi ai lati) tra gli elementi non archiviati; la categoria deve appartenere alla voce indicata. Restituisce inseriti e totali per tipo.
- **NON fa**: non crea conti, categorie o voci. Rifiuta di partire se in `transactions` ci sono già movimenti con data tra la prima e l'ultima dei movimenti passati (tabella bloccata in `share row exclusive`). Import storico già eseguito (14/11/2026).
- **Errori**: nell'intervallo ci sono già movimenti: `55000`; input non valido (non array, tipo/importo/data, importo <= 0): `22023` con la posizione; conto, categoria o voce inesistenti: `23503`; i vincoli della tabella valgono come sempre.
- **Sicurezza**: come sopra, ma `execute` concesso anche a `service_role`.

### `apply_recurrence`
`public.apply_recurrence(p_recurrence_id bigint, p_due_dates date[]) returns integer` (scadenze create)
- **Fa**: per ogni data senza scadenza crea una riga `budget_entries` (`source = 'recurrence'`, voce e categoria della ricorrenza, anno e mese della data, importo = `base_amount`) e la scadenza collegata (`budget_entry_id`) con lo stesso importo. Idempotente: le scadenze già presenti per quella data (anche con importo modificato) non si toccano; date duplicate valgono una volta.
- **NON fa**: non calcola le date (`generateRecurrenceDueDates` in `shared/`); non controlla le righe manuali già presenti sullo stesso mese.
- **Errori**: date nulle o fuori da `start_date .. end_date`, elenco null, ricorrenza archiviata: `22023`; ricorrenza inesistente: `P0002`.

### `regenerate_recurrence_occurrences`
`public.regenerate_recurrence_occurrences(p_recurrence_id bigint, p_due_dates date[], p_today date) returns table (deleted_count, updated_count, created_count)`
- **Fa**: dopo che l'app ha aggiornato la ricorrenza e ricalcolato le date, elimina le scadenze future non modificate non più nell'elenco, aggiorna all'importo base attuale quelle non modificate che restano, crea le mancanti con `apply_recurrence`. Le righe di budget seguono con i trigger.
- **NON fa**: non tocca scadenze passate né modificate a mano; le righe create sono nuove e non verificano righe manuali già presenti (rischio doppio conteggio).
- **Errori**: valori null, date fuori dal periodo, ricorrenza archiviata: `22023`; ricorrenza inesistente: `P0002`. Date prima di `p_today` ignorate.

### `archive_recurrence`
`public.archive_recurrence(p_recurrence_id bigint, p_today date) returns integer` (scadenze eliminate)
- **Fa**: imposta `archived = true` ed elimina le scadenze future non modificate (con le righe di budget).
- **NON fa**: le passate e quelle modificate a mano restano con le loro righe.

### `monthly_summary`
`public.monthly_summary(p_from date, p_to date)`: `stable`, una riga per mese, voce e categoria con `actual` (reale), `planned` (previsto), `kind`, `is_tax` (voce fiscale), `is_closed`. La usa `ai_context`.
- **Fa**: direzione naturale (voce di spesa: uscita +, rimborso -; voce di entrata il contrario). La categoria è quella del movimento o della riga di budget, `null` se manca.
- **NON fa**: non include i trasferimenti. Con un mese a metà il reale conta solo i giorni nell'intervallo mentre il previsto è dell'intero mese: usare mesi interi.
- **Errori**: estremi invertiti o nulli: `22023`.

### `ai_context`
`public.ai_context(p_today date default null) returns jsonb`: `stable`, sola lettura, riusa `monthly_summary`.
- **Fa**: un unico JSON sotto i 45.000 caratteri (se lo supera riduce prima le note per voce, poi i movimenti grandi: `detail_level` 0, 1, 2); campi a zero, nulli o vuoti omessi (`jsonb_strip_nulls`: assente = 0, falso o vuoto). Contenuto:
  - **Anno e periodo**: anno dell'ultimo mese chiuso; `period_actual` da gennaio a quel mese; `unclosed_gaps` = mesi non chiusi prima dell'ultimo chiuso. Senza mesi chiusi restituisce solo `last_closed_month = null`.
  - **Voci**: per voce `actual_ytd`, `planned_ytd`, `partial_actual_open`, `planned_open`, `projection_year_end = actual_ytd + planned_open`; totali per macro-area e tipo. `prior` = fino a due anni precedenti con `same_period` e `full_year` (mai periodi di lunghezza diversa).
  - **`categories`**: dentro ogni voce non fiscale con almeno due categorie con importi, solo reale (`actual_ytd`, `partial_actual_open`, `prior[].same_period`); sparisce a `detail_level` 2.
  - **Descrizioni**: `top_notes` per voce (3 note più pesanti, minuscolo, max 40 caratteri); `large_transactions`: 25 spese e 8 entrate più grandi del periodo, 10 spese dell'anno prima, con data, categoria e commento (max 120 caratteri).
  - **`expected_income`** (entrate di budget dei mesi aperti, `status = in_attesa`), **`recurrences`** (non archiviate e non scadute: prossima scadenza, residuo, `open_ended`), **`fiscal`** (parametri, incassi professionali, `f24_unpaid` da gennaio a dicembre dell'anno dopo max 30, `f24_paid` come totale, rateizzazioni con rate residue), **`cash`** (saldo iniziale, cassa a fine ultimo mese chiuso, flusso previsto, cassa prevista a fine anno).
- **NON fa**: non scrive; non ha il previsto per categoria (`category_planned` lo dichiara).

### Funzioni trigger
`revenue_forecasts_sync_trigger`, `sync_revenue_forecast_entry`, `guard_revenue_forecast`, `sync_forecasts_with_transaction`, `remove_forecast_from_closed_month`, `set_f24_advance_position` (vedi F24), `prevent_moving_collected_category`, `prevent_archiving_with_open_forecasts`, `rename_client_category` (vedi Previsioni di incasso), `flag_manually_modified_occurrence`, `sync_occurrence_budget_entry_amount`, `delete_occurrence_budget_entry` (vedi Ricorrenze). Totale funzioni nel DB: 31. Eccezione alla sicurezza comune: `revenue_forecasts_sync_trigger`, `flag_manually_modified_occurrence`, `sync_occurrence_budget_entry_amount` e `delete_occurrence_budget_entry` hanno ancora `execute` per `public` e `anon` (mai revocato); sono funzioni `returns trigger`, quindi non si possono chiamare direttamente.

## Sicurezza: RLS a utente unico
- RLS attiva su tutte le 19 tabelle; una policy `<table>_owner` per `authenticated` (lettura e scrittura purché `auth.uid()` esista).
- `anon`: privilegi revocati e nessuna policy, quindi nessun accesso.
- Il signup è disattivato (`docs/auth.md`): l'unico utente è il proprietario.
- Ogni nuova tabella abilita RLS e aggiunge la policy nella propria migrazione.

## Seed e test
- `database/supabase/seed.sql` (solo locale, mai sul DB vero): 5 conti, 4 macro-aree (una "Ricavi professionali" con `is_professional = true`), 6 voci e 7 categorie. Ripetibile (inserisce solo ciò che manca, per nome tra i non archiviati). Nessun saldo iniziale. Nomi delle macro-aree provvisori.
- Test pgTAP in `database/supabase/tests/` (25 file, 649 test): vedi `database/README.md`.

## Storia
- Rename in inglese: la migrazione `20261107160400_rename_schema_to_english.sql` ha rinominato tabelle, colonne, enum e valori, vincoli, indici, policy e sequenze create con nomi italiani nelle prime migrazioni (che restano invariate).
- 14/11/2026: import storico eseguito (1.140 movimenti). Copia `budget_entries_backup_20261114` eliminata il 29/11/2026.
- 29/11/2026: eliminata la funzione `ai_summary` (sostituita da `ai_context`); `insights` passata da chiave `year` a chiave `month`.
- 24/12/2026: la categoria di movimenti e righe di budget deve essere della loro voce; eliminata la funzione `reclassify_category_history`.
- 24/12/2026: nuova tabella `clients` (solo scheda, diversa da quella eliminata), aggancio previsione-movimento; la chiusura del mese non cancella più le previsioni.
- 05/12/2026: eliminate `clients`, `client_rates`, `worked_days` e la funzione `replace_revenue_driver_entries` (inutilizzate; le previsioni di incasso stanno in `revenue_forecasts`). Il valore `revenue_driver` dell'enum `budget_entry_source` resta: lo usano le righe generate dalle previsioni.
