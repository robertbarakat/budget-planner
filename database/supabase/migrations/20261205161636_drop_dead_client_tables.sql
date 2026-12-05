-- Eliminate le tabelle del vecchio modello dei ricavi (clienti, tariffe giornaliere, giorni lavorati) e la funzione
-- che le usava: erano vuote e senza riferimenti. Le previsioni di incasso stanno in revenue_forecasts.
-- Il valore 'revenue_driver' dell'enum resta: lo usano le righe di budget generate dalle previsioni.
drop function public.replace_revenue_driver_entries(integer, integer, integer, integer, jsonb);
drop table public.worked_days;
drop table public.client_rates;
drop table public.clients;
