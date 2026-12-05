# Shared

Tipi condivisi e funzioni pure di calcolo, usate da frontend e backend. Comandi, elenco funzioni e uso sono in `README.md`.

## Regole
- Solo funzioni pure: nessun I/O, rete, DB né data corrente (la data si passa come argomento).
- Nessuna dipendenza da `frontend/` o `backend/`.
- Ogni funzione ha test Vitest, con casi limite (anno senza incassi, rateizzazione, arrotondamenti).
- Importi in centesimi interi; arrotondamento half up (`percentOfCents`); formattazione solo ai bordi.
- Parametri fiscali per anno (coefficiente, aliquote, percentuali e date degli acconti) passati come argomento, mai costanti nel codice.
- Tipi del DB generati da Supabase (`npm run gen:types`), mai scritti a mano.
- Prima di dichiarare finito: lint, test e build.

## Regole fiscali implementate (forfettario)
Fonte e dettagli in `docs/specifica.md`, sezione 7. Il commercialista resta la verifica finale.
- Base imponibile = incassi professionali x coefficiente (`taxable-base`); INPS dovuta = base arrotondata x aliquota. "Dovuta" non è una deduzione.
- Imposta sostitutiva = aliquota x (base − INPS versata nell'anno), mai sotto zero; conta la data di pagamento, non l'anno di riferimento (`substitute-tax`). Le rate INPS sono dedotte solo se `deductInstalments` è vero.
- Acconti = base dell'acconto x percentuale, saldo = dovuto − acconti pagati (o previsti); nessun acconto nel primo anno di attività; l'eccedenza è `creditCents` (`advances-balance`). La base di ogni acconto la passa il chiamante (metodo provvisorio: incassi dal 1° gennaio alla scadenza).
- Calendario F24: stesso anno di riferimento, tipo e data si sommano; le rate non si fondono con nulla; importi zero esclusi (`f24-calendar`).
- Rateizzazione: interessi = somma rate − importo rateizzato (`installment-plan`).
- Regola incerta: indica la fonte o scrivi che manca.
