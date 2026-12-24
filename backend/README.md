# Backend

Funzioni Node/TypeScript su Vercel. Regole in `CLAUDE.md`.

## Comandi
```bash
npm install
npm run lint     # oxlint --deny-warnings
npm test         # vitest: 10 file, 135 test
npm run build    # solo controllo dei tipi (tsc --noEmit)
```

## Struttura
- `api/` (qui): handler `GET`/`POST`/... che ritornano `Response`, con i test accanto.
- `../api/` (radice): `ai.ts`, `export.ts` e `health.ts` riesportano gli handler di `backend/api/*.js`. Perché: Vercel rileva le funzioni solo in `api/` della radice.
- `src/config.ts`: `loadConfig()` legge `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` (errore con i soli nomi mancanti).
- `src/import/`: script di import storico, vedi sotto.

## Endpoint
Risposte JSON; errori `{"error": "<messaggio in italiano>"}`.

### `GET /api/health`
Nessuna auth. `200 {"status":"ok"}`.

### `/api/ai` (routine IA)
Auth: `Authorization: Bearer <AI_ROUTINE_KEY>` (chiave di almeno 32 caratteri, confronto timing-safe; query string non accettata). Usa la service role key, ma legge solo `ai_context`, `insights` e gli id di `budget_items`, e scrive solo `insights`.

| Metodo | Parametri | Risposta |
|---|---|---|
| `GET` (o `?view=context`) | | `200 {context, previous}`: `context` = `ai_context(oggi)`; `previous` = `{month, memory}` dell'ultima analisi, o `null` |
| `GET` | `?view=latest` | `200 {insight}` ultima analisi (`month, payload, memory, updated_at`) o `null` |
| `GET` | `?view=history` | `200 {insights}` ultime 24 |
| `POST` | corpo JSON | `201 {ok: true, month}`; upsert su `insights` per mese |
| `PUT`/`PATCH`/`DELETE` | | `405` con `Allow: GET, POST` |

Corpo del `POST` (max 160.000 byte; campi sconosciuti rifiutati, stringhe non vuote senza NUL):
- `month`: `YYYY-MM`, deve essere l'ultimo mese chiuso (`ai_context.last_closed_month`).
- `summary` <= 3000.
- `items` max 25: `budget_item_id` (intero > 0), `title` <= 120, `detail` <= 1500, `nature` (`blocked|contract|reducible|extraordinary|ok`), `amount_ytd` (numero 0..1e9), `annual_saving` (numero 0..10.000.000 o `null`).
- `income_ideas`, `tax_flags`: max 5 ciascuno, `{title <= 120, detail <= 1500}`.
- `memory`: `summary` <= 3000, `follow_ups` max 10 da <= 300, `watch` max 15 `{budget_item_id, note <= 300}`.
- Ogni `budget_item_id` (in `items` e `watch`) deve esistere.

Codici d'errore: `400` vista non valida / JSON non valido / contenuto non valido / mese non ultimo chiuso / voce inesistente; `401` non autorizzato; `405` metodo; `413` corpo > 160.000 byte; `500` configurazione incompleta o errore Supabase (il log riporta solo il codice).

Routine che lo chiama: `docs/routine-ia.md`.

### `POST /api/export` (export su Google Sheet)
Usato dal frontend alla chiusura del mese e da Impostazioni > Export. Auth: `Authorization: Bearer <token di sessione Supabase>` dell'utente loggato (verificato con `auth.getUser`). Il backend non legge il DB: il frontend manda le tabelle già calcolate e qui si scrivono nel foglio Google `Budget Planner <anno>`, che deve già esistere come foglio Google direttamente nella cartella `GOOGLE_FOLDER_ID`. Non crea file: lo scope Drive è di sola lettura (`drive.readonly`, serve a trovare il foglio per nome), la scrittura è su Sheets.

Corpo (max 3.000.000 byte; campi sconosciuti rifiutati): `{ year, sheets }`.
- `year`: intero 2000..2100.
- `sheets`: da 1 a 3 schede, titolo tra `Budget annuo`, `Flusso di cassa`, `Movimenti` (senza ripetizioni), ognuna `{ title, rows }`.
- `rows`: max 20.000 righe da max 30 celle; ogni cella è un testo (max 1000 caratteri, senza NUL), un numero finito o `null`.

Cosa fa: ottiene un token Google con l'account di servizio, cerca il foglio per nome nella cartella, allarga o aggiunge le schede, le svuota e riscrive i valori in una sola chiamata (`RAW`: niente formule, i testi restano testi).

Risposte: `200 {ok, name, url, sheets: [{title, rows}]}`. Errori `{error}`: `400` corpo non valido; `401` token mancante o non valido; `404` foglio dell'anno non trovato nella cartella; `409` più fogli con lo stesso nome; `413` corpo troppo grande; `405` metodo (`Allow: POST`); `500` configurazione incompleta (Supabase o Google); `502` Google ha rifiutato (il messaggio riporta il passaggio e il codice, mai segreti).

## Script di import (una tantum, eseguito il 14/11/2026)
Dettagli e opzioni in `src/import/README.md`. Tutti da `backend/`; quelli che scrivono leggono `../.env` e rifiutano un DB remoto senza `--allow-remote`.
- `npm run import:read`: stampa il numero di righe per foglio dell'Excel.
- `npm run import:preview`: anteprima con report degli scarti, non scrive.
- `npm run import:setup`: crea le anagrafiche mancanti (prova senza `--write`).
- `npm run import:run`: importa i movimenti.
- `npm run import:opening-balances`: saldi iniziali dei conti.
- `npm run import:reconcile`: riconciliazione dopo l'import.

## Variabili d'ambiente
Elenco e dove si impostano: `docs/ambienti.md`. Il backend usa `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (segreta), `AI_ROUTINE_KEY` (segreta, solo `/api/ai`), `GOOGLE_SERVICE_ACCOUNT_JSON` (segreta, chiave dell'account di servizio) e `GOOGLE_FOLDER_ID` (id della cartella che contiene il foglio; solo `/api/export`).
