-- Chiusura del mese: le previsioni di incasso di quel mese spariscono, il budget no.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.macro_areas (name, is_professional) values ('t_pro', true);
insert into public.budget_items (macro_area_id, name, kind) select id, 't_cliente', 'income' from public.macro_areas where name = 't_pro';
-- Due previsioni: una incassa a maggio 2030, l'altra a giugno 2030
insert into public.revenue_forecasts (budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate)
select id, 2030, 3, 2030, 5, 10, 300 from public.budget_items where name = 't_cliente';
insert into public.revenue_forecasts (budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate)
select id, 2030, 4, 2030, 6, 5, 300 from public.budget_items where name = 't_cliente';

select is((select count(*)::int from public.budget_entries where source = 'revenue_driver' and year = 2030), 2, 'prima: due righe di budget dal driver');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.closed_months (year, month) values (2030, 5)$$, 'chiudere il mese riesce (RLS valida)');
reset role;

select is((select count(*)::int from public.revenue_forecasts where collection_year = 2030 and collection_month = 5), 0, 'la previsione del mese chiuso è sparita');
select is((select count(*)::int from public.revenue_forecasts where collection_year = 2030 and collection_month = 6), 1, 'quella di un altro mese resta');
select is((select amount from public.budget_entries where source = 'revenue_driver' and year = 2030 and month = 5), 3000.00::numeric, 'la riga di budget del mese chiuso non cambia');
select is((select amount from public.budget_entries where source = 'revenue_driver' and year = 2030 and month = 6), 1500.00::numeric, 'la riga di budget dell''altro mese non cambia');

-- Riaprire il mese non ripristina nulla
delete from public.closed_months where year = 2030 and month = 5;
select is((select count(*)::int from public.revenue_forecasts where collection_year = 2030 and collection_month = 5), 0, 'riaprendo il mese la previsione non torna');
select is((select count(*)::int from public.budget_entries where source = 'revenue_driver' and year = 2030 and month = 5), 1, 'e la riga di budget resta');

-- Chiudere un mese senza previsioni non fa nulla
select lives_ok($$insert into public.closed_months (year, month) values (2030, 7)$$, 'chiudere un mese senza previsioni riesce');
select is((select count(*)::int from public.revenue_forecasts), 1, 'le altre previsioni restano');

select * from finish();
rollback;
