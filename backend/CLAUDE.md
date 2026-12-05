# Backend

Funzioni Node/TypeScript su Vercel. Comandi, endpoint e variabili: `README.md`.

## Regole
- Ogni funzione valida l'input e autentica il chiamante prima di toccare i dati (oggi `/api/ai` con `AI_ROUTINE_KEY`).
- Segreti solo come variabili d'ambiente. Mai nel repo, mai nei log (si loggano solo i codici d'errore).
- La logica di calcolo sta in `shared/`: qui solo orchestrazione. Non duplicarla.
- La service role key aggira la RLS: si usa solo lato server, solo in funzioni amministrative esplicite e commentate. `/api/ai` legge solo `ai_context`, `insights` e gli id di `budget_items`, e scrive solo `insights`: non allargarlo.
- Errori con codice HTTP corretto; messaggi per l'utente in italiano, log in inglese.

## Trabocchetti Vercel
- Vercel rileva le funzioni solo in `api/` nella radice del repo: ogni endpoint nuovo in `backend/api/` va riesportato da `api/<nome>.ts`.
- Nei file di `backend/api/` niente import da `../src/*.ts` (Vercel non risolve l'estensione `.ts`): le variabili si leggono nel file stesso.
- Le variabili Vercel valgono solo per i deploy successivi alla modifica.
- Chiavi e segreti incollati senza a capo finale.

## Piano futuro, non implementato
Export settimanale su Google Sheets con cron (solo sul file creato per questo, mai sul foglio "Budget 2026"). Oggi `vercel.json` non ha cron.

## Prima di chiudere
Lint, test e build; elenca le variabili d'ambiente nuove. Nessun deploy, push o modifica di variabili Vercel senza autorizzazione esplicita.
