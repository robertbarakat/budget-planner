# Frontend

React + Vite + TypeScript, lint con Oxlint. Comandi, cartelle e mappa rotta -> pagina -> tabelle in `README.md` (non ripetuti qui).

## Librerie
- Dati dal server: React Query (cache, stati di caricamento ed errore). Stato locale (grafica, preferenze salvate in locale): solo React (`useState`) e `localStorage`.
- Componenti interattivi accessibili (modali, menu, select, toast): Radix UI (pacchetto `radix-ui`), senza stile proprio; lo stile è in CSS con i token.
- Pezzi comuni da riusare: `Button` e `Form` (niente doppio invio: `onClick`/`onSubmit` restituiscono la promessa), `ConfirmDialog` (conferme), `LoadState` con `loadStatus` (caricamento, offline, errore).
- Niente Axios: i dati passano da `@supabase/supabase-js`.

## Stile
- CSS puro con custom properties. Vietati SCSS, Tailwind, CSS-in-JS.
- Token in `src/styles/tokens.css`, reset minimo in `src/styles/base.css`. Documentazione in `docs/design-tokens.md`.
- Nei componenti niente valori hardcoded di colori, spazi, raggi, font: usa solo i token.
- Un file `.css` accanto a ogni componente. Mobile first; i breakpoint vengono dai token (`src/styles/breakpoints.ts`).
- Fonte dei token: `docs/mockups/` (IBM Plex Sans per testo, IBM Plex Mono per le cifre).
- Elementi nuovi identici a quelli esistenti: riusa i componenti di `src/components/`, niente stili inventati.

## Codice
- TypeScript stretto, niente `any`. Tipi dal pacchetto `shared/` (non ridefinirli).
- Nessun calcolo fiscale o di budget nei componenti: importa le funzioni da `shared/`. La logica pura della UI sta in `src/lib/`.
- Accesso ai dati solo tramite `src/api/`. Nessuna chiamata `supabase.from(` o `.rpc(` fuori dai servizi.
- Livello dati: una classe per area (`ClassificationService`, `AccountsService`, `TransactionsService`, `BudgetService`, `RecurrencesService`, `RevenueService`, `TaxService`, `InsightsService`, `ExportService`, più `AuthService`). I servizi usano `BaseService` (CRUD generico) per le loro tabelle; `ArchivableService` per `macro_areas`, `budget_items`, `categories`, `accounts`. `TransactionsService` estende `BaseService`; gli altri lo compongono. `RevenueService` gestisce `revenue_forecasts`: un "cliente" è una voce di entrata della macro-area professionale (il nome sta lì), con la scheda anagrafica nella tabella `clients`. `InsightsService` legge `insights` direttamente da Supabase (la pagina Analisi IA non passa da `/api/ai`). `ExportService` non usa Supabase per i dati: fa `POST /api/export` con il token della sessione (tabelle costruite da `lib/export-tables.ts`); chiudere un mese lo avvia in background.
- Gli errori diventano `AppError` con messaggio in italiano. Ogni area ha un file `*.queries.ts` con gli hook React Query; i componenti usano solo gli hook. Nuove tabelle o funzioni SQL: aggiungi il metodo al servizio dell'area, mai chiamate sparse.
- Le chiavi di cache stanno in `queryKeys`; una mutazione invalida le query delle aree che toccano gli stessi dati.
- Mesi e testi in italiano. Importi formattati con Intl it-IT, in EUR, font mono.

## Accessibilità e UX
- Target tappabili di almeno 44px, etichette su ogni input, contrasto sufficiente.
- Non affidare il significato solo al colore (spese in rosso: aggiungi anche segno).
- Il pulsante "nuovo movimento" deve essere raggiungibile con una mano sola.

## Prima di chiudere
`npm run lint`, `npm test`, `npm run build`, poi verifica sull'app vera a 390px e a 1440px con un utente di prova su Supabase locale (variabili passate nel comando, mai `.env.local` né l'utente vero). Nessun commit, push o deploy senza autorizzazione esplicita.
