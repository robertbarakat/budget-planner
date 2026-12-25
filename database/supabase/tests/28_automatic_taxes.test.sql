-- Tasse automatiche: posizione dell'acconto, lettura unica, sync_taxes, rateizzazioni e "Pago" in una sola transazione.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Fixture: anno 2099, lontano dai dati veri.
insert into public.tax_parameters (year, profitability_coefficient, inps_rate, substitute_tax_rate, activity_start_year, first_advance_due_date, second_advance_due_date)
values (2099, 67, 26.07, 15, 2098, '2099-06-30', '2099-11-30');
insert into public.macro_areas (name) values ('t_macro');
insert into public.accounts (name) values ('t_conto');
update public.budget_items set tax_role = null where tax_role is not null;
insert into public.budget_items (macro_area_id, name, kind, tax_role)
select m.id, 't_' || r, 'expense', r::public.tax_role from public.macro_areas m, unnest(array['substitute_tax', 'inps', 'substitute_tax_interest', 'inps_interest']) r where m.name = 't_macro';
insert into public.categories (budget_item_id, name) select id, name || '_cat' from public.budget_items where name like 't\_%';
create function pg_temp.item(p text) returns bigint language sql as $$ select id from public.budget_items where name = 't_' || p $$;
create function pg_temp.cat(p text) returns bigint language sql as $$ select id from public.categories where name = 't_' || p || '_cat' $$;
create function pg_temp.dl(p_type text, p_due date) returns public.f24_deadlines language sql as
  $$ select d from public.f24_deadlines d where d.tax_type = p_type::public.tax_type and d.due_date = p_due and d.installment_id is null $$;
create function pg_temp.v() returns text language sql as $$ select public.tax_snapshot() ->> 'version' $$;

-- 1) Posizione dell'acconto
insert into public.f24_deadlines (reference_year, tax_type, due_date, amount) values
  (2099, 'inps_advance', '2099-06-30', 1000.01), (2099, 'inps_advance', '2099-11-30', 500),
  (2098, 'inps_balance', '2099-06-30', 300), (2099, 'substitute_tax_advance', '2099-06-30', 200);
select is((pg_temp.dl('inps_advance', '2099-06-30')).advance_position, 1::smallint, 'il primo acconto prende la posizione 1 dalla data');
select is((pg_temp.dl('inps_advance', '2099-11-30')).advance_position, 2::smallint, 'il secondo la 2');
select is((pg_temp.dl('inps_balance', '2099-06-30')).advance_position, null, 'il saldo non ha posizione');
select throws_ok($$insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, advance_position) values (2099, 'inps_balance', '2099-07-01', 1, 1)$$, '23514', null, 'posizione solo sugli acconti');
select throws_ok($$insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, advance_position) values (2099, 'inps_advance', '2099-07-01', 1, 1)$$, '23505', null, 'un solo primo acconto per tributo e anno');
select throws_ok($$insert into public.f24_deadlines (reference_year, tax_type, due_date, amount) values (2098, 'inps_balance', '2099-06-30', 1)$$, '23505', null, 'niente scadenze intere doppie');

savepoint zero;
select lives_ok($$update public.f24_deadlines set amount = 0, is_amount_manual = true where tax_type = 'inps_advance' and due_date = '2099-11-30'$$, 'un importo intero si scrive a zero');
select throws_ok($$update public.f24_deadlines set amount = -1 where tax_type = 'inps_advance' and due_date = '2099-11-30'$$, '23514', null, 'sotto zero no');
rollback to savepoint zero;

-- 2) sync_taxes
select throws_ok($$select public.sync_taxes('vecchia', '{}', null, null)$$, '40001', null, 'dati cambiati dopo la lettura: rifiuta');
insert into public.budget_entries (budget_item_id, year, month, amount, source) values
  (pg_temp.item('inps'), 2099, 1, 11, 'tax'), (pg_temp.item('inps'), 2099, 6, 12, 'tax'), (pg_temp.item('inps'), 2099, 6, 13, 'manual'),
  (pg_temp.item('inps'), 2099, 6, 14, 'recurrence'), (pg_temp.item('inps'), 2097, 6, 15, 'tax');
insert into public.closed_months (year, month) values (2099, 1), (2099, 2);
select lives_ok(format($$select public.sync_taxes(%L, %L, array[2099], %L)$$, pg_temp.v(),
  jsonb_build_object(
    'update', jsonb_build_array(jsonb_build_object('id', (pg_temp.dl('substitute_tax_advance', '2099-06-30')).id, 'due_date', '2099-07-20', 'amount', 210)),
    'delete', jsonb_build_array((pg_temp.dl('inps_advance', '2099-11-30')).id),
    'create', jsonb_build_array(jsonb_build_object('reference_year', 2099, 'tax_type', 'substitute_tax_advance', 'due_date', '2099-11-30', 'amount', 77, 'advance_position', 2, 'installment_id', null))),
  jsonb_build_array(jsonb_build_object('budget_item_id', pg_temp.item('inps'), 'year', 2099, 'month', 6, 'amount', 1300.01))), 'aggiorna, crea, toglie e riscrive il budget');
select is((pg_temp.dl('substitute_tax_advance', '2099-07-20')).amount, 210.00::numeric, 'aggiornata, data compresa');
select is((pg_temp.dl('inps_advance', '2099-11-30')).id, null, 'tolta');
select is((pg_temp.dl('substitute_tax_advance', '2099-11-30')).amount, 77.00::numeric, 'creata');
select results_eq($$select year::int, month::int, amount, source::text from public.budget_entries where budget_item_id = pg_temp.item('inps') order by 1, 2, 3$$,
  $$values (2097, 6, 15.00, 'tax'), (2099, 1, 11.00, 'tax'), (2099, 6, 13.00, 'manual'), (2099, 6, 14.00, 'recurrence'), (2099, 6, 1300.01, 'tax')$$,
  'solo le righe tax dei mesi aperti dell''anno: chiusi, manuali, ricorrenze e altri anni intatti');

create function pg_temp.sync(p jsonb) returns void language sql as $$ select public.sync_taxes(pg_temp.v(), p, null, null) $$;
update public.f24_deadlines set is_amount_manual = true where id = (pg_temp.dl('substitute_tax_advance', '2099-07-20')).id;
select throws_ok(format('select pg_temp.sync(%L)', jsonb_build_object('update', jsonb_build_array(jsonb_build_object('id', (pg_temp.dl('substitute_tax_advance', '2099-07-20')).id, 'due_date', '2099-07-20', 'amount', 1)))), '22023', null, 'importo a mano: non cambia');
select throws_ok(format('select pg_temp.sync(%L)', jsonb_build_object('delete', jsonb_build_array((pg_temp.dl('substitute_tax_advance', '2099-07-20')).id))), '22023', null, 'importo a mano: non si toglie');
select lives_ok(format('select pg_temp.sync(%L)', jsonb_build_object('update', jsonb_build_array(jsonb_build_object('id', (pg_temp.dl('substitute_tax_advance', '2099-07-20')).id, 'due_date', '2099-06-30', 'amount', 210)))), 'importo a mano: la data si può spostare');
select throws_ok($$select pg_temp.sync('{"create":[{"reference_year":2099,"tax_type":"inps_advance","due_date":"2099-02-10","amount":5,"advance_position":2}]}')$$, '22023', null, 'mese chiuso: non si crea');
select throws_ok(format('select public.sync_taxes(pg_temp.v(), ''{}'', array[2099], %L)', jsonb_build_array(jsonb_build_object('budget_item_id', pg_temp.item('inps'), 'year', 2099, 'month', 2, 'amount', 1))), '22023', null, 'mese chiuso: nessuna riga di budget');
select throws_ok(format('select pg_temp.sync(%L)', jsonb_build_object('delete', jsonb_build_array((pg_temp.dl('inps_balance', '2099-06-30')).id),
  'create', jsonb_build_array(jsonb_build_object('reference_year', 2099, 'tax_type', 'inps_advance', 'due_date', '2099-07-10', 'amount', 5, 'advance_position', 1)))), '23505', null, 'errore a metà');
select isnt((pg_temp.dl('inps_balance', '2099-06-30')).id, null, 'errore a metà: la scadenza tolta prima dell''errore è ancora lì');

-- 3) Rateizzare
create function pg_temp.lines() returns jsonb language sql as $$ select '[
  {"tax_type":"inps_advance","reference_year":2099,"quota":500,"last_number":null,"total_amount":1000.01},
  {"tax_type":"substitute_tax_advance","reference_year":2099,"quota":105,"last_number":null,"total_amount":210}]'::jsonb $$;
create function pg_temp.rows(p_last numeric) returns jsonb language sql as $$ select jsonb_build_array(
  jsonb_build_object('number', 1, 'due_date', '2099-06-30', 'tax_type', 'inps_advance', 'reference_year', 2099, 'principal', 500, 'interest', 0),
  jsonb_build_object('number', 1, 'due_date', '2099-06-30', 'tax_type', 'substitute_tax_advance', 'reference_year', 2099, 'principal', 105, 'interest', 0),
  jsonb_build_object('number', 2, 'due_date', '2099-07-30', 'tax_type', 'inps_advance', 'reference_year', 2099, 'principal', p_last, 'interest', 0.9),
  jsonb_build_object('number', 2, 'due_date', '2099-07-30', 'tax_type', 'substitute_tax_advance', 'reference_year', 2099, 'principal', 105, 'interest', 0.19)) $$;
select throws_ok($$select public.save_installment_plan(null, 't_piano', pg_temp.lines(), pg_temp.rows(500))$$, '22023', 'Le rate non tornano con l''importo da rateizzare', 'un centesimo in meno: rifiuta');
select is((select count(*)::int from public.installment_plans where description = 't_piano'), 0, 'e non resta niente');
select lives_ok($$select public.save_installment_plan(null, 't_piano', pg_temp.lines(), pg_temp.rows(500.01))$$, 'prima rata nello stesso giorno dell''importo intero');
create function pg_temp.plan() returns bigint language sql as $$ select id from public.installment_plans where description = 't_piano' $$;
select is((select total_amount from public.installment_plans where id = pg_temp.plan()), 1210.01::numeric, 'capitale = importo di prima');
select is((pg_temp.dl('inps_advance', '2099-06-30')).id, null, 'l''intero non è più nel calendario');
select is((select count(*)::int from public.f24_deadlines d join public.installments i on i.id = d.installment_id where i.plan_id = pg_temp.plan() and d.amount = i.amount and d.due_date = i.due_date), 4, 'ogni rata ha la sua scadenza');
select is((select replaced_manual_amount from public.installment_lines where plan_id = pg_temp.plan() and tax_type = 'substitute_tax_advance'), 210.00::numeric, 'l''importo a mano sostituito è ricordato');
select throws_ok(format('select pg_temp.sync(%L)', jsonb_build_object('update', (select jsonb_agg(jsonb_build_object('id', d.id, 'due_date', d.due_date, 'amount', 1)) from public.f24_deadlines d where d.installment_id is not null and d.reference_year = 2099))), '22023', null, 'il ricalcolo non cambia le rate');
select lives_ok($$select public.edit_installment_rate(jsonb_build_array(jsonb_build_object('id', (select id from public.installments where plan_id = pg_temp.plan() and number = 1 and tax_type = 'inps_advance'), 'principal', 600, 'interest', 0, 'interest_manual', false)))$$, 'cambia una rata dal calendario');
select results_eq($$select l.total_amount, (select sum(i.principal) from public.installments i where i.plan_id = l.plan_id and i.tax_type = l.tax_type) from public.installment_lines l where l.plan_id = pg_temp.plan() and l.tax_type = 'inps_advance'$$,
  $$values (1100.01, 1100.01)$$, 'cambiata una rata dal calendario, il totale del suo tributo segue il capitale');
select lives_ok($$select public.cancel_installment_plan(pg_temp.plan())$$, 'nessuna rata versata: si annulla');
select is((select count(*)::int from public.f24_deadlines where reference_year = 2099 and installment_id is not null), 0, 'le rate spariscono');
select results_eq($$select amount, is_amount_manual from public.f24_deadlines where tax_type = 'substitute_tax_advance' and due_date = '2099-06-30'$$, $$values (210.00, true)$$, 'l''importo a mano torna com''era');

select lives_ok($$select public.save_installment_plan(null, 't_piano', pg_temp.lines(), pg_temp.rows(500.01))$$, 'si rateizza di nuovo');

-- 4) Pago
create function pg_temp.ids(p_due date) returns bigint[] language sql as $$ select array_agg(id order by id) from public.f24_deadlines where due_date = p_due and reference_year = 2099 $$;
create function pg_temp.moves(p_due date, p_extra numeric default 0) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('deadline_id', d.id, 'budget_item_id', pg_temp.item('inps'), 'category_id', pg_temp.cat('inps'), 'amount', d.amount + p_extra))
    from public.f24_deadlines d where d.id = any (pg_temp.ids(p_due)) $$;
create function pg_temp.acc() returns bigint language sql as $$ select id from public.accounts where name = 't_conto' $$;
select throws_ok($$select public.pay_f24(pg_temp.ids('2099-06-30'), '2099-06-30', pg_temp.acc(), 't_f24', pg_temp.moves('2099-06-30', 1))$$, '22023', null, 'importo cambiato: rifiuta');
select throws_ok(format($$select public.pay_f24(pg_temp.ids('2099-06-30'), '2099-06-30', pg_temp.acc(), 't_f24', %L)$$,
  jsonb_set(pg_temp.moves('2099-06-30'), '{1,category_id}', '-1')), '23503', null, 'errore sul secondo movimento');
select is((select count(*)::int from public.transactions where comment = 't_f24'), 0, 'errore a metà: nessun movimento resta');
select is(public.pay_f24(pg_temp.ids('2099-06-30'), '2099-06-30', pg_temp.acc(), 't_f24', pg_temp.moves('2099-06-30')), 2, 'paga: due movimenti');
select throws_ok($$select public.pay_f24(pg_temp.ids('2099-06-30'), '2099-06-30', pg_temp.acc(), 't_f24', pg_temp.moves('2099-06-30'))$$, '22023', 'Questo F24 risulta già versato', 'secondo Pago: rifiuta');
select is((select count(*)::int from public.transactions where comment = 't_f24'), 2, 'nessun movimento doppio');

-- Rate in parte versate
select throws_ok($$select public.cancel_installment_plan(pg_temp.plan())$$, '22023', null, 'con rate versate non si annulla');
select lives_ok(format($$select public.save_installment_plan(pg_temp.plan(), 't_piano', pg_temp.lines(), %L)$$, pg_temp.rows(300) || '[
  {"number":3,"due_date":"2099-08-30","tax_type":"inps_advance","reference_year":2099,"principal":200.01,"interest":1.02}]'::jsonb), 'si modificano le rate che restano');
select results_eq($$select i.number::int, i.principal, d.transaction_id is not null from public.installments i join public.f24_deadlines d on d.installment_id = i.id where i.plan_id = pg_temp.plan() and i.tax_type = 'inps_advance' order by 1$$,
  $$values (1, 500.00, true), (2, 300.00, false), (3, 200.01, false)$$, 'la versata resta, le altre cambiano');
select throws_ok(format($$select public.save_installment_plan(pg_temp.plan(), 't_piano', pg_temp.lines(), %L)$$, (select jsonb_agg(case when x ->> 'number' = '1' then x || '{"principal":1}' else x end) from jsonb_array_elements(pg_temp.rows(999.01)) x)), '22023', null, 'una rata versata non si può cambiare: i conti non tornano');

-- F24 intero già versato: non si rateizza
insert into public.f24_deadlines (reference_year, tax_type, due_date, amount) values (2098, 'substitute_tax_balance', '2099-06-30', 50);
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment) values ('expense', '2099-06-30', 50, pg_temp.acc(), pg_temp.cat('inps'), pg_temp.item('inps'), 't_saldo');
update public.f24_deadlines set transaction_id = (select id from public.transactions where comment = 't_saldo') where reference_year = 2098 and tax_type = 'substitute_tax_balance';
select throws_ok($$select public.save_installment_plan(null, 't_altro', '[{"tax_type":"substitute_tax_balance","reference_year":2098,"quota":25,"total_amount":50}]',
  '[{"number":1,"due_date":"2099-06-30","tax_type":"substitute_tax_balance","reference_year":2098,"principal":50,"interest":0}]')$$, '22023', 'Questo F24 è già versato: non si può rateizzare', 'già versato: non si rateizza');

-- 5) Permessi
select ok(not has_function_privilege('anon', f, 'execute') and has_function_privilege('authenticated', f, 'execute'), f || ': solo utenti autenticati')
  from unnest(array['public.tax_snapshot()', 'public.sync_taxes(text,jsonb,integer[],jsonb)', 'public.save_installment_plan(bigint,text,jsonb,jsonb)', 'public.cancel_installment_plan(bigint)', 'public.pay_f24(bigint[],date,bigint,text,jsonb)']) f;

-- Piano a quote: capitale scritto a mano dal calendario resta anche modificando la rateizzazione
create function pg_temp.quota() returns bigint language sql as $$ select id from public.installment_plans where description = 't_quote' $$;
create function pg_temp.save_quota(p numeric) returns bigint language sql as $$ select public.save_installment_plan(pg_temp.quota(), 't_quote',
  '[{"tax_type":"inps","reference_year":2097,"quota":10}]', jsonb_build_array(
  jsonb_build_object('number', 1, 'due_date', '2099-03-10', 'tax_type', 'inps', 'reference_year', 2097, 'principal', p, 'interest', 1),
  jsonb_build_object('number', 2, 'due_date', '2099-04-10', 'tax_type', 'inps', 'reference_year', 2097, 'principal', p, 'interest', 2))) $$;
select lives_ok('select pg_temp.save_quota(10)', 'piano a quote');
select public.edit_installment_rate(jsonb_build_array(jsonb_build_object('id', (select id from public.installments where plan_id = pg_temp.quota() and number = 1), 'principal', 50, 'interest', 3, 'interest_manual', false)));
select lives_ok('select pg_temp.save_quota(20)', 'si ricalcola');
select results_eq($$select i.principal, i.interest, d.amount from public.installments i join public.f24_deadlines d on d.installment_id = i.id where i.plan_id = pg_temp.quota() order by i.number$$,
  $$values (50.00, 3.00, 53.00), (20.00, 2.00, 22.00)$$, 'la rata a mano resta, l''altra si ricalcola');

select * from finish();
rollback;
