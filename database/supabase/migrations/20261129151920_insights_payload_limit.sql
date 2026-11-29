-- Le analisi sono più ricche (consigli fino a 1.500 caratteri, riepilogo fino a 3.000): il tetto del payload passa da 32 KB a 128 KB.
-- Il caso peggiore (25 voci e 10 spunti da 1.500 caratteri, tutti da 2 byte) sta sotto i 128 KB; la memoria resta a 32 KB.
alter table public.insights drop constraint insights_payload_size;
alter table public.insights add constraint insights_payload_size check (pg_column_size(payload) <= 131072);
