# Ambienti e variabili d'ambiente

## Ambienti
| Ambiente | Dove gira | Database | Come si pubblica |
|---|---|---|---|
| Sviluppo | PC locale (`vite`, Supabase locale con Docker) | Supabase locale (`supabase start`) oppure il progetto remoto | a mano |
| Preview | Vercel, un deploy per ogni branch/PR | progetto Supabase remoto `budget-planner` | push di un branch |
| Produzione | Vercel, da `main` | progetto Supabase remoto `budget-planner` | merge su `main` (previa autorizzazione esplicita) |

C'è un solo progetto Supabase remoto (`joknxejlzsaogyuggzsy`): preview e produzione usano lo stesso database.

## Variabili
| Variabile | Usata da | Segreta | Sviluppo | Preview | Produzione |
|---|---|---|---|---|---|
| `VITE_SUPABASE_URL` | frontend | no (pubblica) | `frontend/.env.local` | Vercel | Vercel |
| `VITE_SUPABASE_ANON_KEY` | frontend | no (chiave pubblicabile) | `frontend/.env.local` | Vercel | Vercel |
| `SUPABASE_URL` | backend | no | `.env` (radice) | Vercel | Vercel |
| `SUPABASE_SERVICE_ROLE_KEY` | backend (`/api/ai`, import) | **sì** | `.env` (radice) | no | Vercel |
| `AI_ROUTINE_KEY` | backend (`/api/ai`) | **sì** | `.env` (radice) | no | Vercel |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | backend (`/api/export`) | **sì** (tutto il contenuto del file JSON dell'account di servizio) | `.env` (radice) | no | Vercel |
| `GOOGLE_FOLDER_ID` | backend (`/api/export`) | no (config) | `.env` (radice) | no | Vercel |
| `CRON_SECRET` | cron (non ancora usata) | **sì** | `.env` | no | no |

Note:
- Le variabili `VITE_*` finiscono nel bundle del browser: mai metterci segreti. La service role key non va mai nel frontend.
- Le variabili segrete si inseriscono a mano (dashboard Vercel → Settings → Environment Variables, tipo *Sensitive*). Non passano da chat, ticket o repo.
- `.env.example` elenca i nomi; i file `.env` e `.env.local` reali sono ignorati da git.
- In locale, con `supabase start`, URL e chiavi del database locale sono quelli stampati dal comando.
- Il backend legge e valida le variabili in `backend/src/config.ts`, il frontend in `frontend/src/api/env.ts`: se ne manca una, l'errore elenca solo i nomi.
- Le variabili Vercel valgono solo per i deploy successivi; i valori si incollano senza a capo finale.
- `frontend/.env.local` punta al database vero. Per provare in locale: Supabase locale (`supabase start`) con un utente di prova, passando `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` come variabili d'ambiente; mai l'utente vero.
