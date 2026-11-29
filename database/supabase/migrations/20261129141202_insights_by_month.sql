-- Il consulente IA analizza un mese alla volta: una riga per mese analizzato (l'ultimo mese chiuso), con
--  * `payload`: l'analisi mostrata all'utente (forma controllata dall'endpoint backend/api/ai.ts);
--  * `memory`: il dossier che la routine rilegge il mese dopo (punti da seguire, voci da tenere d'occhio).
-- `month` è il primo giorno del mese analizzato. Nessuna tabella nuova: si cambia la chiave da `year` a `month`.
-- La migrazione si ferma se la tabella contiene righe: la chiave non si converte da sola, va deciso a mano.

do $$
begin
  if exists (select 1 from public.insights) then
    raise exception 'insights contiene già righe: non cambio la chiave senza decisione esplicita' using errcode = '55000';
  end if;
end
$$;

alter table public.insights drop column year; -- toglie con sé la chiave primaria e il vincolo sull'anno
alter table public.insights add column month date not null;
alter table public.insights add constraint insights_pkey primary key (month);
alter table public.insights add constraint insights_month_first_day check (month = date_trunc('month', month)::date);
alter table public.insights add column memory jsonb not null default '{}'::jsonb;
alter table public.insights add constraint insights_memory_object check (jsonb_typeof(memory) = 'object');
alter table public.insights add constraint insights_memory_size check (pg_column_size(memory) <= 32768);
