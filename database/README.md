# Database

Supabase Postgres. Directory di lavoro della CLI: `database/`. Regole in `CLAUDE.md`, schema in `docs/schema.md`.
Migrazioni in `supabase/migrations` (45), dati iniziali solo locali in `supabase/seed.sql`.

**Nessuna modifica al DB vero (scritture, migrazioni, cancellazioni) senza autorizzazione esplicita dell'utente.** Un solo DB per preview e produzione.

## Locale
Serve Docker in esecuzione.
```bash
npx supabase start    # stack locale (Studio: http://127.0.0.1:54323)
npx supabase stop
npx supabase db reset # ricostruisce da zero: migrazioni + seed
npx supabase test db  # tutti i test pgTAP
```

## Nuova migrazione
```bash
npx supabase migration new descrizione_breve
```
Mai modificare una migrazione già applicata: se ne crea una nuova. Prima si prova in locale (`db reset` + `test db`), poi si aggiornano `docs/schema.md` e i tipi (`npm run gen:types` in `shared/`).

**Regola versioni**: dopo `apply_migration` sul DB vero, si rinomina il file locale con la versione (timestamp) restituita dal DB, così i nomi in `migrations/` coincidono con quelli del DB vero.

## Test SQL (pgTAP)
18 file in `supabase/tests/`, 415 test, tutti passano. Ogni file gira in una transazione annullata: non lascia dati. Elenco: `ls supabase/tests` (vincoli, RLS, ricorrenze, fiscale, rateizzazioni, F24, import, `monthly_summary`, `insights`, `ai_context`, chiusura mese). Con una nuova tabella o un nuovo vincolo si aggiunge il test.

## Progetto remoto
Progetto `budget-planner`, ref `joknxejlzsaogyuggzsy`, regione eu-west-1.
```bash
npx supabase login
npx supabase link --project-ref joknxejlzsaogyuggzsy
```
