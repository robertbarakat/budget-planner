# Database

Supabase Postgres. Migrazioni in `database/supabase/migrations`, directory di lavoro della CLI: `database/`. Comandi in `README.md`, schema in `docs/schema.md`.

## Regole
- **DB vero**: ogni scrittura o migrazione, e anche ogni lettura, solo con autorizzazione esplicita dell'utente. Le verifiche si fanno in locale.
- Prima si prova sempre in locale: `npx supabase db reset` poi `npx supabase test db`. Solo dopo, e con autorizzazione, si applica al DB vero e si controllano gli advisor.
- Una migrazione per cambiamento, nome con data e descrizione. Mai modificare una migrazione già applicata: ne crei una nuova.
- **Versioni**: dopo `apply_migration` rinomina il file locale con la versione restituita dal DB.
- Dopo ogni migrazione: aggiorna `docs/schema.md` e rigenera i tipi (`npm run gen:types` in `shared/`, da DB locale).
- RLS attiva su ogni tabella (utente unico): policy `<table>_owner` per `authenticated`, `anon` senza privilegi.
- Identificatori in snake_case e in inglese (tabelle, colonne, enum e valori, vincoli, indici, policy), coerenti con i tipi di `shared/`. Le etichette in italiano stanno nei dati e nel frontend.
- Importi in `numeric(12,2)`, date in `date`, mai float. Vincoli (not null, check, foreign key) e indici dove servono.
- Funzioni: `security invoker`, `search_path` vuoto, `execute` revocato a `public` e `anon`.
- Dati iniziali in `database/supabase/seed.sql` (solo locale, ripetibile).
- Ogni tabella o vincolo nuovo ha il suo test pgTAP.
- Operazioni distruttive sul DB vero (DROP, TRUNCATE, DELETE massivi, reset): conferma esplicita; l'import storico è già stato fatto (14/11/2026).
