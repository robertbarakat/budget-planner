# Specifica – Budget Planner

Stato: aggiornata al 24/12/2026, da aggiornare quando una decisione cambia. Le decisioni prese sono nella sezione 10.

## 1. Obiettivo
Gestionale personale per un libero professionista in regime forfettario (P.IVA). Tiene insieme:
- il **budget previsto** dell'intero anno (previsione);
- il **consuntivo reale**, aggiornato man mano con i movimenti inseriti;
- spese e entrate professionali e personali, più un **modulo fiscale** separato dalle spese.

Un solo utente. Web app PWA usata da telefono (inserimento rapido) e desktop (analisi). Un solo database condiviso. UI in italiano, valuta EUR, mesi in italiano.

## 2. Stack e decisioni prese
- **Nomi nel codice**: tutti gli identificatori (tabelle, colonne, enum e valori, variabili, funzioni, tipi, file) sono in inglese; l'italiano resta nei dati, nei testi per l'utente e nella documentazione. Glossario sotto.
- Monorepo GitHub `budget-planner`: frontend/, backend/, database/, shared/, docs/.
- Frontend: React + Vite + TypeScript, Oxlint, CSS puro con custom properties (niente SCSS). Lo scrive Claude per intero (decisione dell'autore, 2026-11-08). Librerie: React Query (dati dal server e cache), Radix UI (componenti accessibili senza stile). Niente Axios.
- Database e autenticazione: Supabase (Postgres, row level security, utente unico). Migrazioni in database/supabase/migrations.
- Backend: funzioni Node su Vercel (`/api/health`, `/api/ai`, `/api/export`).
- Calcoli (fiscale, previsioni) in funzioni pure in shared/, testate con Vitest.
- Gestione lavoro: Jira non si usa più (niente ticket né chiavi nei commit); le chiavi `BP-n` citate più sotto sono storiche. Documentazione nel repo (docs/), non su Confluence.
- Solo online all'inizio. L'uso offline (coda di inserimenti sul telefono) non è un requisito iniziale: si valuta a fine progetto (epic 11).
- Export su Google Sheets: unidirezionale DB -> Sheet, implementato (`/api/export`). L'app non legge dal foglio.

### Glossario italiano -> inglese (nomi nel codice)
| Italiano | Inglese | Note |
|---|---|---|
| conto / saldo iniziale | `accounts` / `opening_balances` | |
| macro-area, voce di budget, categoria | `macro_areas`, `budget_items`, `categories` | |
| movimento: spesa, entrata, trasferimento | `transactions`: `expense`, `income`, `transfer` | |
| riga di budget | `budget_entries` | origine = `source`: `manual`, `revenue_driver`, `recurrence`, `tax` |
| ricorrenza, scadenza | `recurrences`, `recurrence_occurrences` | periodicità = `frequency`: `monthly`, `bimonthly`, `quarterly`, `semiannual`, `annual` |
| mese chiuso | `closed_months` | |
| importo, anno, mese, nome, data | `amount`, `year`, `month`, `name`, `transaction_date` / `due_date` | |

## 3. Modello dati

### Conti
Bancoposta, Cash, Postepay sono i conti iniziali, inseriti come **dati** (seed), non come elenco fisso nel codice. Ogni conto ha un **saldo iniziale** per anno. Il saldo iniziale dell'anno riporta quello finale dell'anno precedente, oppure si imposta a mano. Oggi dall'app si imposta solo a mano: il riporto è calcolato nel codice ma non ha ancora un comando.

### Anagrafiche modificabili dall'app
Conti, categorie, voci di budget e macro-aree sono dati gestibili dall'utente: aggiungere, rinominare, riordinare, archiviare. Regole:
- Un elemento archiviato sparisce dalle scelte di inserimento ma resta nello storico e nelle viste degli anni in cui è stato usato.
- Non si elimina un elemento che ha movimenti o righe di budget collegati: si archivia.
- Spostare una categoria su un'altra voce di budget (dello stesso tipo) sposta tutto ciò che è collegato, anche lo storico: ricorrenze della categoria, movimenti e budget della categoria. Spostare una voce in un'altra macro-area porta con sé tutto. In entrata o uscita dai ricavi professionali l'app avvisa (cambiano le tasse, anche degli anni passati); una voce di uscita non può entrarci.
- Nessun nome di conto, categoria, voce o macro-area è scritto nel codice: solo nei dati.

### Classificazione
`categoria` (livello di inserimento, es. Pizza, Bar, Supermercato) -> `voce di budget` (livello di previsione, es. Food & leisure) -> `macro-area` (raggruppamento per la vista di sintesi). Più categorie confluiscono in una voce (N:1).

### Movimenti reali
Tipi: **spesa**, **entrata**, **trasferimento** (tra conti, senza effetto sul totale). Campi: data, importo, conto (e conto di destinazione per i trasferimenti), categoria, voce di budget (sempre quella della categoria: lo garantisce il database, anche per le righe di budget), commento, tag facoltativo. Valuta unica EUR.

### Righe di budget
Una riga per **voce + anno + mese** con importo previsto. Origine (`source`): `manual`, `revenue_driver`, `recurrence`, `tax`. Il budget è libero: si può inserire su qualsiasi anno e mese, senza vincoli di sequenza.

### Ricorrenze
Pagamenti periodici (es. mutuo, abbonamenti), ciascuno con la sua categoria (quindi la sua voce): movimenti e righe di budget la usano, il nome non conta. Una categoria, una voce o una macro-area usata da una ricorrenza in corso non si archivia; sotto un elemento archiviato una ricorrenza non si crea, non si ripristina e non si prolunga. Generano righe di budget alle scadenze. L'importo si può **modificare a ogni scadenza** senza cambiare le altre.

### Mese chiuso
Flag per mese. Mese **chiuso**: le viste mostrano il reale. Mese **aperto** (corrente e futuri): si mostra il previsto, affiancato al reale parziale quando c'è. "Chiudi mese" è un'azione esplicita.

## 4. Regole di calcolo
- Totale mese = somma dei movimenti reali (se chiuso) oppure previsto (se non chiuso).
- **Saldo progressivo di cassa** = saldo iniziale dell'anno + somma cumulata dei flussi mese per mese, con mesi chiusi a reale e gli altri a previsto.
- Scostamento = reale - previsto, per voce e per mese.
- I trasferimenti non cambiano la cassa totale, solo i saldi dei singoli conti.

## 5. Viste
1. **Cronologica (flusso di cassa)**: elenco mese per mese, con saldo progressivo. Mobile e web.
2. **Per categoria / macro-area**: previsto vs reale, per mese e per anno. Dettaglio per voce.
3. **Matrice web**: voci x mesi. Nei mesi chiusi la cella mostra il reale; in quelli aperti il previsto e, sotto, il reale finora.
4. **Home mobile**: cassa prevista a fine mese, saldo di ogni conto, spese del mese reale vs previsto, ultime registrazioni, prossime scadenze.
5. **Nuovo movimento (mobile)**: inserimento in pochi tocchi (tipo, importo, conto, categoria, data, commento).

Schermate di riferimento in `docs/mockups/`. I dati nei mockup sono illustrativi; i colori, i font e le spaziature sono quelli da riprendere.

## 6. Previsione dei ricavi (driver), clienti e incassi
Tutto parametrabile dall'app: nessun cliente o tariffa è scritto nel codice.

### Modello
- Il **cliente** resta la voce di budget di entrata della macro-area professionale (`macro_areas.is_professional`). La **scheda** (`clients`, chiave = la voce) contiene i soli dati anagrafici e l'accordo (tariffa giornaliera abituale, fine contratto): il nome sta solo sulla voce. Rinominando il cliente si rinomina anche la sua categoria con lo stesso nome. Archiviato = voce archiviata.
- Ogni **previsione** (`revenue_forecasts`) è: voce, mese di **competenza** (`work_year`/`work_month`), giorni (0 < giorni <= 31), tariffa giornaliera, mese di **incasso** (`collection_year`/`collection_month`).
- Ricavo della previsione = giorni x tariffa, e finisce nel mese di incasso (anche di un altro anno).
- Una previsione è **incassata** se è agganciata a un movimento (`transaction_id`), altrimenti è **aperta**. Una previsione aperta si può segnare **Inevaso** (`lost_at`: soldi persi). Non ci sono altri stati. Un movimento copre **una sola** previsione (vincolo nel database): due previsioni pagate con un bonifico unico sono due movimenti.

### Regole
- Ogni inserimento, modifica o eliminazione di una previsione ricalcola la riga di budget `revenue_driver` di quella voce e di quel mese di incasso. Se il mese di incasso è chiuso, non si tocca nulla.
- **Incassato**: per ogni previsione scelta crea il suo movimento di entrata (stessa data e conto, importo e commento propri, modificabili), lo aggancia; il mese previsto resta, anche se i soldi arrivano in un altro mese, e la riga di budget non cambia; tutti o nessuno. Nel budget si sommano sulla riga del cliente. In alternativa si aggancia la previsione a un'entrata già registrata (anche dalla proposta che compare dopo «Nuovo movimento», che resta).
- Una previsione incassata non si modifica né si elimina: prima si toglie l'aggancio. Data e importo del movimento non toccano la previsione; se non è più un'entrata di quel cliente, o viene eliminato, la previsione torna aperta dov'era.
- **Inevaso**: la previsione resta nella scheda ma non genera budget (quindi esce da cassa prevista e stima delle tasse; i mesi chiusi non cambiano) e non conta come aperta per archiviazione, «da incassare» e chiusura del mese. Si può riaprire.
- **Modifica**: è l'unico modo per cambiare il mese di incasso di una previsione aperta; non si può scegliere un mese chiuso. Se la previsione stava in un mese chiuso, il suo importo esce dalla riga di quel mese: una previsione sta in un mese solo. Alla chiusura, le previsioni si spostano prima di chiudere.
- **Chiusura del mese**: le previsioni non si cancellano. Per quelle ancora aperte nel mese si sceglie il nuovo mese (proposto il successivo aperto): prima si spostano, poi si chiude: la previsione spostata non resta nel mese chiuso.
- Un cliente (o il suo gruppo) con previsioni aperte non si archivia. Una categoria con incassi agganciati non si sposta su un'altra voce.
- L'incasso reale è un movimento sulla voce: l'app confronta previsto e reale.

### Schermate
Impostazioni > Clienti: elenco (incassato nell'anno, da incassare, prossimo incasso, «Nuovo cliente») e scheda del cliente (incassi previsti, incassi ricevuti anno per anno, anagrafica e accordo, archivia/ripristina).

## 7. Modulo fiscale (separato dalle spese)
Regime forfettario. Parametri **modificabili per anno**, mai fissi nel codice.
- Base imponibile = incassi dell'anno x **coefficiente di redditività 67%**.
- **INPS Gestione Separata**: 26,07% sulla base (24% se si ha altra copertura previdenziale). Fonte: circolare INPS n. 8 del 3 febbraio 2026, riportata da ecnews.
- **Imposta sostitutiva**: 15% (5% se start-up) su (base imponibile - contributi INPS **effettivamente versati nell'anno**). Principio di cassa.
- **Acconti e saldo**: percentuali, importi e date sono parametri per anno, ricavati dall'F24 del commercialista e inseriti nell'app. Non vanno fissati nel codice.
  - **Metodi degli acconti** (scelti per ogni acconto nei parametri fiscali): **storico** = percentuale del dovuto dell'anno scorso; **previsionale** = percentuale cumulata del dovuto stimato a fine anno sugli incassi dell'anno, meno quanto è già previsto (es. con 50 + 50 il secondo acconto chiude l'anno, senza eccedenze).
  - **Percentuali distinte** per INPS e imposta, per primo e secondo acconto (quattro per anno); la migrazione ha copiato i valori esistenti. Il 2° acconto previsionale non va sotto zero.
  - **Anno nuovo**: i parametri sono proposti da quelli dell'anno prima (date spostate di un anno), modificabili; nulla si salva prima di «Conferma e salva».
  - **Passaggio d'anno**: saldo e versamenti dell'anno prima entrano subito nel calcolo, da soli. Rate, scadenze versate o scritte a mano vincono sempre.
  - **Versato in eccesso**: se gli acconti superano il dovuto, il credito è mostrato separato per INPS e imposta. Dopo la chiusura di dicembre si può scalare dagli acconti dello stesso tributo dell'anno dopo (prima il primo, il resto sul secondo) con «Scala dal prossimo acconto», importo modificabile, mai in automatico. Si può scalare anche solo una parte: il resto si toglie in seguito (se dal primo si è già scalato qualcosa, va sul secondo) e la scritta resta finché c'è credito; non tocca F24 versati, scritti a mano o rate; il resto resta disponibile. Per correggere si usa «Modifica importo» sull'F24. Il credito scalato conta nel saldo una volta sola; non è deducibile dall'imposta come versamento. Come compensare lo conferma il commercialista.
  - **Scritto a mano**: acconti, saldi (dal calendario F24) e importo del credito si possono sempre sostituire; l'app mostra cosa direbbe il calcolo e permette di tornarci. Si può scrivere anche zero: niente da versare, e il ricalcolo non lo tocca.
- **Rateizzazione**: entità propria (rate con interessi; gli interessi si ricavano per differenza tra importo rateizzato e somma delle rate). Esempio dal foglio 2026: interessi 1.920,27 EUR, da riconciliare.
- Archiviare una rateizzazione la nasconde solo dalla lista: le rate restano nei calcoli e nel calendario. Dal calendario si cambia una rata non versata: capitale per tributo, interessi calcolati o a mano; quanto scritto a mano resta anche modificando la rateizzazione.
- **Tasse automatiche**: scadenze F24 e righe `tax` del budget si aggiornano da sole all'apertura e dopo ogni modifica (`frontend/src/lib/tax-sync.ts`). Non cambiano mai F24 versati, importi a mano, rate, mesi chiusi e anni senza parametri. Un residuo di un centesimo è un arrotondamento: niente F24 né budget. Se l'aggiornamento non riesce restano le cifre di prima, con «Riprova». «Pago» resta manuale.
- **Tasse effettive e previste**: le effettive contano solo l'incassato e fanno gli F24; le previste contano anche le previsioni, fanno il budget e si leggono soltanto. Nel budget un importo versato, a mano o a rate prende il posto della previsione.
- **Rateizza** (F24 con saldo o primo acconto): si scrive il numero di rate; date, capitale per tributo e interessi li calcola l'app e si possono cambiare, l'ultima rata pareggia il totale. Date proposte: la prima alla data dell'F24, poi il 16 di ogni mese (20 ad agosto). L'importo intero esce dal calendario. Si annulla finché nessuna rata è versata.
- **Calendario F24**: scadenze con importi, che alimentano la riga "Imposte" del budget previsto.
- Il primo anno di attività è il 2025 (nessun acconto dovuto per quell'anno).
- I contributi versati nell'anno sono deducibili anche se pagati a rate (indicazione dell'autore); resta un parametro modificabile. Il commercialista resta la verifica finale di tutte le regole.

### Regola di cassa per INPS e imposta (spiegata dall'autore, da confermare col commercialista)
Tutto si basa su ciò che è stato effettivamente incassato o versato nell'anno, non sull'anno di competenza.
1. Base imponibile dell'anno = incassi dell'anno x 67%.
2. **INPS dovuta** sull'anno = base x 26,07%. Si paga in anni diversi (saldo nell'anno dopo, eventuali acconti); è un importo "dovuto", non una deduzione.
3. **INPS versata** nell'anno = somma dei pagamenti INPS fatti in quell'anno, qualunque sia l'anno cui si riferiscono (saldo dell'anno precedente + acconti dell'anno corrente).
4. Imposta sostitutiva dell'anno = 15% x (base dell'anno - INPS **versata** nell'anno). Non va sotto zero.

Esempio (cifre di prova, non reali):
- **2025** (primo anno, nessun versamento INPS nel 2025): incassi 10.000 -> base 6.700 -> imposta 15% x 6.700 = 1.005, senza alcuna deduzione. INPS dovuta sul 2025 = 6.700 x 26,07% = 1.746,69, pagata nel 2026.
- **2026**: incassi 20.000 -> base 13.400. INPS versata nel 2026 = 1.746,69 (INPS 2025) + A (eventuali acconti INPS 2026 pagati nel 2026). Imposta = 15% x (13.400 - 1.746,69 - A).
- **Dal 2027** non ci sono più casi particolari: ogni anno si deduce l'INPS versata in quell'anno (saldo dell'anno prima + acconti dell'anno corrente).

Conseguenza per il codice: l'INPS dovuta e l'INPS versata sono due grandezze distinte. La prima si calcola dalla base (funzione pura); la seconda è un elenco di pagamenti con data, che è l'input dell'imposta. Il caso 2025 va coperto da un test.

### Parametri confermati e incassi professionali (BP-97)
- Valori confermati dall'autore il 2026-11-07, applicati da due anni con il commercialista: coefficiente di redditività 67%, aliquota INPS Gestione Separata 26,07%, imposta sostitutiva 15%. Restano parametri per anno, modificabili dall'app (BP-109).
- **Incassi ai fini fiscali**: contano solo le entrate professionali. Si identificano per macro-area: le entrate le cui voci di budget appartengono alla macro-area dei ricavi professionali (nome nei dati, scelto dall'autore: "Ricavi professionali"). Le altre entrate non entrano nella base imponibile. Poiché nessun nome è scritto nel codice, la macro-area è marcata con l'attributo `macro_areas.is_professional`.

Differenza con la spesa: le imposte non si inseriscono a mano come spese, sono calcolate. Il versamento reale resta un movimento, collegato alla scadenza F24.

## 8. Import storico (una tantum)
- **Eseguito il 14/11/2026** (1.140 movimenti nel DB vero). Ora il DB contiene dati reali: gli script (`backend/` `import:*`) non si rieseguono. Si eseguiva **una sola volta**, su DB vuoto, il giorno del passaggio, da un Excel esportato dall'app Android attuale ("Budget e finanze", `ru.innim.my_finance`). Dopo il passaggio la vecchia app non si usa più.
- L'export non ha ID di riga: **niente re-import con deduplica**.
- Fogli: `Spese`, `Entrate`, `Bonifici`. Colonne: Data e ora, Categoria, Conto, Importo in valuta predefinita, Valuta predefinita, Importo in valuta del conto, Valuta conto, Importo in valuta della transazione, Valuta transazione, Tag, Commento.
- Le 63 categorie dell'app confluiscono in circa 30 voci del foglio. Serve una **tabella di mappatura** categoria (+ commento) -> voce:
  - N:1 semplice: Luce, Gas, Acqua -> Utenze; Ristorante, Pizza, Bar, Supermercato -> Food & leisure.
  - Dipende dal commento: Prestiti -> Prestito Alba / Mobili Alba (MondoConv) / Cofidis; Casa + "Denise" -> Travaux Jounieh.
  - Stipendio con cliente nel commento -> riga entrata per cliente.
- Procedura: anteprima e report degli scarti prima di scrivere; poi scrittura in una transazione.
- **Saldi iniziali per conto**: non si digitano a memoria. Il giorno dell'import l'utente inserisce il saldo attuale di ogni conto; il sistema ricava il saldo iniziale dell'anno = saldo attuale - movimenti importati. Controllo: la somma dei saldi iniziali 2026 deve dare 42.929,33 EUR (totale del foglio "Budget 2026"); in caso di scarto, mostrarlo.
- Il file Excel contiene dati personali: non va committato (cartella `docs/import-data/` ignorata da git).

## 9. Export su Google Sheets (implementato)
- DB -> Google Sheet, solo scrittura: a richiesta dal frontend (Impostazioni > Export) e alla chiusura del mese. Nessun cron previsto.
- Foglio di riferimento per il formato: "Budget 2026", id `19yQwDNLnRQ29baRxhMSNirOvfhdGK2IuBuAdcyL0Teo`. L'export scrive tre schede: `Budget annuo`, `Flusso di cassa`, `Movimenti`.
- La scheda "Analytic" del vecchio foglio **non si replica**: l'export è guidato dai dati dell'app. Le "Imposte" delle macro-aree vanno riconciliate solo in quella fase.
- L'accesso a Sheets avviene con un account di servizio le cui credenziali stanno solo nelle variabili d'ambiente.

## 10. Decisioni prese
1. Offline: solo online all'inizio; l'offline si valuta a fine progetto.
2. Saldi: la home mostra la cassa prevista e il saldo di ogni conto con il totale.
3. Saldi iniziali per conto: ricavati il giorno dell'import (vedi sezione 8), non digitati a memoria.
4. Tariffe e ritardi d'incasso: confermati (sezione 6).
5. Imposte: calcolate dal modulo fiscale, non inserite a mano.
6. Acconti: parametri per anno presi dall'F24 del commercialista (sezione 7).
7. Contributi pagati a rate: deducibili, parametro modificabile.

8. Driver ricavi: previsioni per voce con mese di competenza e di incasso (sezione 6), al posto di clienti, tariffe e ritardi. La scheda cliente (24/12/2026) è solo anagrafica e accordo: il cliente resta la voce.
9. Analisi IA mensile (sezione 12).

Non ci sono decisioni aperte che blocchino l'avvio.

## 11. Ordine di sviluppo
1. Fondamenta: ambienti, Supabase, Vercel, repo. **Fatto.**
2. Schema database e dati iniziali. **Fatto.**
3. Design token e base del front-end. **Fatto.**
4. Conti e movimenti, con gestione delle anagrafiche. **Fatto.**
5. Previsione e driver ricavi. **Fatto** (nel modello della sezione 6).
6. Viste, ricorrenze, modulo fiscale (parametri, F24, rateizzazioni). **Fatto.**
7. Import storico. **Fatto** (14/11/2026).
8. Analisi IA (sezione 12). **Fatto**; la routine cloud mensile è attiva.
9. Export su Google Sheets. **Fatto** (`/api/export`).
10. PWA, offline, deploy. Deploy su Vercel e PWA **fatti**; offline **da valutare**.

## 12. Analisi IA (consulente mensile)
- Un'analisi per mese chiuso: voci classificate per natura (`blocked`, `contract`, `reducible`, `extraordinary`, `ok`), spunti sulle entrate, segnalazioni fiscali, riassunto e memoria per l'analisi successiva. Salvata nella tabella `insights` (una riga per mese).
- Dati in ingresso: la funzione DB `ai_context(oggi)` (JSON con reale, previsto, anni precedenti, categorie, ricorrenze, fiscale, cassa).
- Endpoint `/api/ai` (Vercel, chiave `AI_ROUTINE_KEY`): legge contesto e analisi, salva una nuova analisi con validazione rigida.
- Pagina **Analisi IA** (`/cash-flow/ai-analysis`): mostra l'ultima analisi, leggendo `insights` direttamente da Supabase.
- La routine cloud mensile (prevista il 2 di ogni mese) è **attiva** (ultima esecuzione riuscita il 02/12/2026). Testo e dettagli in `docs/routine-ia.md`.
