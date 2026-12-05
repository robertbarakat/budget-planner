# Budget Planner

Gestionale personale per P.IVA forfettaria: budget annuo previsto + consuntivo reale in tempo reale. Web app PWA (mobile + desktop), un solo DB. UI in italiano, valuta EUR.

## Regole di lavoro con l'utente (prevalgono su tutte le altre, comprese quelle più sotto)
1. **Verifica totale, scolpita nel marmo.** Ogni analisi, ogni lavoro e ogni risposta si basano su verifiche fatte da te, tutte, con la massima pignoleria, in modo scrupoloso e maniacale: ogni test e ogni controllo dalla A alla Z, senza eccezioni. È VIETATO dire all'utente "non so", "non l'ho testato", "devo verificare", "questo l'ho lasciato indietro", "ho fatto solo una parte": se non lo sai, lo verifichi tu, subito, con ogni mezzo che hai (codice, database, Docker, browser, ricerche, prove reali, ambienti di prova). L'utente lo interpelli SOLO dopo aver esaurito ogni verifica possibile; in quel caso dichiari cosa hai provato una per una, cosa resta impossibile da verificare e perché, e chiedi come procedere. Un'analisi non modifica nulla; le verifiche non lasciano tracce (dati di prova sempre annullati o in ambienti locali).
2. **Niente senza autorizzazione.** Non fai nulla (modifiche ai file, al database, commit, push, deploy, migrazioni, cancellazioni) senza che l'utente lo abbia chiesto o autorizzato. Un'autorizzazione vale solo per ciò che ha chiesto. Questa regola prevale su ogni punto sotto che dice di procedere senza chiedere conferma.
3. **Dubbi: prima verifichi tutto, poi chiedi, mai iniziative.** Un dubbio che si risolve con una verifica lo risolvi tu (regola 1); se resta, o se è una scelta che spetta all'utente, non prendi iniziative e fai una domanda. Ogni domanda dà il contesto necessario perché l'utente sappia come risponderti: cosa hai trovato, perché è un dubbio, le opzioni con le loro conseguenze e la tua raccomandazione. Sintetica ma completa: né una sbrodolata illeggibile né due parole.
4. **Il design si mostra interattivo.** Quando l'utente chiede di vedere qualcosa di grafico, gli fai vedere un prototipo con cui può interagire (schermate vere dell'app o un widget cliccabile), mai un'immagine statica o un wireframe. Prima di dire "fatto" verifichi sull'app vera nel browser almeno a 390px e 1440px e misuri, senza dichiarare finito ciò che non hai guardato.

## Struttura
- frontend/  React + Vite + TypeScript, Oxlint, CSS puro con custom properties (niente SCSS)
- backend/   funzioni Node su Vercel (`/api/health`, `/api/ai`)
- database/  Supabase Postgres, migrazioni in database/supabase/migrations
- shared/    tipi e funzioni pure di calcolo (fiscale)
- docs/      architettura, schema, specifica, mockup, convenzioni

## Leggi prima di lavorare
- docs/architettura.md: mappa dell'app (rotte, livello dati, API, flussi)
- docs/schema.md: database (tabelle, funzioni, trigger)
- docs/specifica.md: modello dati, viste, regole fiscali
- docs/mockups/: schermate di riferimento (colori, font, spazi)
- il CLAUDE.md della cartella in cui lavori

## Modello in breve
- Conti (Bancoposta, Cash, Postepay) con saldo iniziale.
- Categorie -> voce di budget -> macro-area.
- Movimenti reali: spesa, entrata, trasferimento.
- Righe di budget per voce + anno + mese (source: manual, revenue_driver, recurrence, tax).
- Driver ricavi: previsioni di incasso (`revenue_forecasts`) sulle voci della macro-area professionale; un trigger ricalcola la riga di budget del mese di incasso.
- Ricorrenze con importo modificabile a ogni scadenza.
- Mese "chiuso" = si mostra il reale; altrimenti il previsto. Budget libero su qualsiasi anno e mese.
- Viste: cronologica mese per mese con saldo progressivo; per categoria/macro-area (previsto vs reale); sul web anche matrice voci x mesi; Analisi IA (ultima analisi mensile, scritta da `/api/ai`).

## Regole
- Rispondi in italiano, breve e diretto, senza spiegazioni superflue.
- Nel codice tutti gli identificatori sono in inglese: tabelle, colonne, enum e relativi valori, vincoli, indici, policy, variabili, funzioni, metodi, tipi, file e cartelle. L'italiano sta solo nei dati (seed), nei testi per l'utente e nei commenti. Se la specifica usa nomi italiani, nel codice li traduci; se due fonti si contraddicono, fermati e chiedi.
- Ogni modifica a file, database (anche le letture del DB vero), migrazioni, commit, push e deploy solo con autorizzazione esplicita dell'utente. Le scritture sul foglio Google "Budget 2026" mai.
- Dopo una migrazione applicata al DB, il file locale in `database/supabase/migrations` prende la versione restituita dal DB.
- Flusso git: a lavoro autorizzato e con lint, test e build passati, commit su main con messaggio descrittivo in italiano; push solo se autorizzato. Niente branch per ticket. Vercel pubblica da main.
- Mai stampare o committare chiavi e segreti.
- Regole fiscali: segnala ogni dubbio. Vanno confermate dal commercialista.
- Non toccare cartelle fuori dal compito della sessione.
- Prima di dichiarare un lavoro finito: lint, test e build della cartella toccata.
