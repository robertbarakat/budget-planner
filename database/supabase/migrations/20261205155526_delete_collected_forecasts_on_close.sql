-- Chiudendo un mese, le previsioni di incasso con quel mese di incasso spariscono: sono state incassate e il mese
-- mostra il reale. La riga di budget (origine revenue_driver) NON si tocca: l'eliminazione delle previsioni attiva
-- sync_revenue_forecast_entry, che non modifica i mesi chiusi (la riga di closed_months esiste già in questa transazione).
-- Riaprire il mese non ripristina le previsioni.
create or replace function public.delete_collected_revenue_forecasts()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.revenue_forecasts where collection_year = new.year and collection_month = new.month;
  return null;
end;
$$;

create trigger closed_months_delete_collected_forecasts
  after insert on public.closed_months
  for each row execute function public.delete_collected_revenue_forecasts();

revoke all on function public.delete_collected_revenue_forecasts() from public, anon;
