-- Previsione inserita una sola volta: la finestra "Nuovo incasso previsto" genera una chiave quando si apre.
-- Se la risposta del server si perde e si preme di nuovo "Aggiungi", la stessa chiave aggiorna la riga già salvata
-- invece di crearne una seconda. Due previsioni uguali inserite apposta hanno chiavi diverse e restano due.

alter table public.revenue_forecasts add column request_id uuid;
alter table public.revenue_forecasts add constraint revenue_forecasts_request_id_key unique (request_id);
