begin;
select plan(3);

insert into public.macro_areas(name, is_professional) values ('Prova chiave', true);
insert into public.budget_items(macro_area_id, name, kind) select id, 'Cliente chiave', 'income' from public.macro_areas where name = 'Prova chiave';

-- Lo stesso invio ripetuto (stessa chiave) aggiorna la riga: ne resta una.
insert into public.revenue_forecasts(budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate, request_id)
select id, 2031, 1, 2031, 2, 3, 100, '00000000-0000-0000-0000-000000000001' from public.budget_items where name = 'Cliente chiave';
insert into public.revenue_forecasts(budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate, request_id)
select id, 2031, 1, 2031, 2, 3, 100, '00000000-0000-0000-0000-000000000001' from public.budget_items where name = 'Cliente chiave'
on conflict (request_id) do update set days = excluded.days, daily_rate = excluded.daily_rate;
select is((select count(*)::int from public.revenue_forecasts where work_year = 2031), 1, 'stessa chiave: una sola previsione');
select is((select sum(b.amount) from public.budget_entries b join public.budget_items i on i.id = b.budget_item_id where i.name = 'Cliente chiave'), 300.00, 'il budget la conta una volta');

-- Due previsioni uguali inserite apposta (chiavi diverse o assenti) restano due.
insert into public.revenue_forecasts(budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate, request_id)
select id, 2031, 1, 2031, 2, 3, 100, '00000000-0000-0000-0000-000000000002' from public.budget_items where name = 'Cliente chiave';
select is((select count(*)::int from public.revenue_forecasts where work_year = 2031), 2, 'chiavi diverse: restano due');

select * from finish();
rollback;
