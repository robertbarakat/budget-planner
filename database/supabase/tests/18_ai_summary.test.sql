-- Riepilogo per l'analisi con IA: reale, previsto, rimborsi, trasferimenti, categorie mancanti e permessi.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture: ogni movimento di spesa o entrata ha una categoria (vincolo transactions_type_consistency)
insert into public.macro_areas (name) values ('t_casa');
insert into public.budget_items (macro_area_id, name, kind) select id, 't_spesa', 'expense' from public.macro_areas where name = 't_casa';
insert into public.budget_items (macro_area_id, name, kind) select id, 't_ricavo', 'income' from public.macro_areas where name = 't_casa';
insert into public.categories (budget_item_id, name) select id, 't_luce' from public.budget_items where name = 't_spesa';
insert into public.categories (budget_item_id, name) select id, 't_altro' from public.budget_items where name = 't_spesa';
insert into public.categories (budget_item_id, name) select id, 't_fatture' from public.budget_items where name = 't_ricavo';
insert into public.accounts (name) values ('t_conto'), ('t_conto2');

-- Spesa 100 (luce), spesa 50 e rimborso 30 (altro), entrata 500, trasferimento 999 e previsto 140 senza categoria
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
select 'expense', '2026-03-10', 100, a.id, c.id, c.budget_item_id from public.accounts a, public.categories c where a.name = 't_conto' and c.name = 't_luce';
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
select 'expense', '2026-03-11', 50, a.id, c.id, c.budget_item_id from public.accounts a, public.categories c where a.name = 't_conto' and c.name = 't_altro';
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
select 'income', '2026-03-12', 30, a.id, c.id, c.budget_item_id from public.accounts a, public.categories c where a.name = 't_conto' and c.name = 't_altro';
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
select 'income', '2026-03-13', 500, a.id, c.id, c.budget_item_id from public.accounts a, public.categories c where a.name = 't_conto' and c.name = 't_fatture';
insert into public.transactions (type, transaction_date, amount, account_id, destination_account_id)
select 'transfer', '2026-03-14', 999, a.id, d.id from public.accounts a, public.accounts d where a.name = 't_conto' and d.name = 't_conto2';
insert into public.budget_entries (budget_item_id, year, month, amount) select id, 2026, 3, 140 from public.budget_items where name = 't_spesa';

select is((select sum(actual) from public.monthly_summary('2026-03-01', '2026-03-31') where budget_item = 't_spesa'), 120.00::numeric,
  'spesa: 100 + 50 - rimborso 30 = 120');
select is((select sum(actual) from public.monthly_summary('2026-03-01', '2026-03-31') where budget_item = 't_ricavo'), 500.00::numeric,
  'entrata: 500');
select is((select sum(planned) from public.monthly_summary('2026-03-01', '2026-03-31') where budget_item = 't_spesa'), 140.00::numeric,
  'previsto della voce: 140');
select is((select count(*)::int from public.monthly_summary('2026-03-01', '2026-03-31') where budget_item = 't_spesa' and category is null and actual = 0 and planned = 140), 1,
  'il previsto senza categoria ha category null');
select is((select actual from public.monthly_summary('2026-03-01', '2026-03-31') where category = 't_altro'), 20.00::numeric,
  'categoria altro: 50 - rimborso 30 = 20');
select is((select count(*)::int from public.monthly_summary('2026-03-01', '2026-03-31') where macro_area = 't_casa' and actual = 999), 0,
  'i trasferimenti non compaiono');
select is((select count(*)::int from public.monthly_summary('2026-04-01', '2026-04-30') where macro_area = 't_casa'), 0,
  'un mese senza dati non produce righe');

select is(jsonb_array_length(public.ai_summary('2026-01-01', '2026-03-31')->'months'), 3, 'ai_summary: tre mesi nel periodo');
select is((select jsonb_array_length(ca->'actual') from jsonb_array_elements(public.ai_summary('2026-01-01', '2026-03-31')->'macro_areas') ma,
            jsonb_array_elements(ma->'items') it, jsonb_array_elements(it->'categories') ca where it->>'name' = 't_ricavo' limit 1), 3,
  'ai_summary: le serie sono allineate ai mesi');
select is((select (ca->'actual'->>2)::numeric from jsonb_array_elements(public.ai_summary('2026-01-01', '2026-03-31')->'macro_areas') ma,
            jsonb_array_elements(ma->'items') it, jsonb_array_elements(it->'categories') ca where it->>'name' = 't_ricavo' limit 1), 500::numeric,
  'ai_summary: importo di marzo nella terza posizione');

select throws_ok($$select * from public.monthly_summary('2026-12-31', '2026-01-01')$$, '22023', null, 'intervallo invertito rifiutato');
select throws_ok($$select public.ai_summary(null, '2026-01-01')$$, '22023', null, 'estremo nullo rifiutato');

select ok(not has_function_privilege('anon', 'public.ai_summary(date,date)', 'execute'), 'anon non può eseguire ai_summary');
select ok(not has_function_privilege('anon', 'public.monthly_summary(date,date)', 'execute'), 'anon non può eseguire monthly_summary');
select ok(has_function_privilege('authenticated', 'public.ai_summary(date,date)', 'execute'), 'authenticated può eseguire ai_summary');

select * from finish();
rollback;
