begin;
select plan(20);
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
set local role authenticated;

select lives_ok($$insert into public.tax_parameters (year, profitability_coefficient, inps_rate, substitute_tax_rate, activity_start_year, first_advance_due_date, second_advance_due_date)
  values (2041, 67, 26.07, 15, 2040, '2041-06-30', '2041-11-30')$$, 'parametri');
select results_eq($$select substitute_tax_first_advance_percent, substitute_tax_second_advance_percent, inps_first_advance_percent, inps_second_advance_percent from public.tax_parameters where year = 2041$$,
  $$values (50.00, 50.00, 50.00, 50.00)$$, 'quattro percentuali');
select lives_ok($$update public.tax_parameters set inps_first_advance_percent = 40 where year = 2041$$, 'INPS distinta');
select throws_ok($$update public.tax_parameters set inps_second_advance_percent = 101 where year = 2041$$, '23514', null, 'fuori 0-100');

insert into public.f24_deadlines (reference_year, tax_type, due_date, amount) values
  (2041, 'inps_advance', '2041-06-30', 1000), (2041, 'inps_advance', '2041-11-30', 2000);

select lives_ok($$select public.apply_tax_credit(2041, 'inps', 1000, 27.05, '[{"due_date":"2041-06-30","amount":0},{"due_date":"2041-11-30","amount":1972.95}]')$$, 'scala');
select results_eq($$select due_date::text, amount from public.f24_deadlines where reference_year = 2041 order by 1$$, $$values ('2041-11-30', 1972.95::numeric)$$, 'giugno tolto, novembre ridotto');
select results_eq($$select first_amount, second_amount from public.tax_credits where year = 2041 and tax = 'inps'$$, $$values (1000.00, 27.05)$$, 'quanto scalato');
select lives_ok($$select public.apply_tax_credit(2041, 'inps', 0, 0, '[{"due_date":"2041-06-30","amount":1000},{"due_date":"2041-11-30","amount":2000}]')$$, 'annulla');
select results_eq($$select due_date::text, amount from public.f24_deadlines where reference_year = 2041 order by 1$$, $$values ('2041-06-30', 1000.00), ('2041-11-30', 2000.00)$$, 'torna com''era');
select throws_ok($$select public.apply_tax_credit(2041, 'inps', -1, 0, '[]')$$, '22023', 'Importo da scalare non valido', 'negativo');
select throws_ok($$select public.apply_tax_credit(2050, 'inps', 1, 0, '[]')$$, '22023', null, 'senza parametri');
select throws_ok($$select public.apply_tax_credit(2041, 'inps', 1, 0, '[{"due_date":"2041-07-01","amount":1}]')$$, '22023', 'Scadenza non valida', 'data estranea: tutto annullato');
select is((select first_amount from public.tax_credits where year = 2041 and tax = 'inps'), 0.00, 'nessuna traccia del tentativo');

update public.f24_deadlines set is_amount_manual = true, amount = 900 where reference_year = 2041 and due_date = '2041-06-30';
select public.apply_tax_credit(2041, 'inps', 0, 10, '[{"due_date":"2041-06-30","amount":500},{"due_date":"2041-11-30","amount":1990}]');
select is((select amount from public.f24_deadlines where reference_year = 2041 and due_date = '2041-06-30'), 900.00, 'importo a mano intatto');

insert into public.accounts (name) values ('tc_conto');
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
select 'expense', '2041-11-30', 1990, (select id from public.accounts where name = 'tc_conto'), c.id, c.budget_item_id from public.categories c join public.budget_items b on b.id = c.budget_item_id where b.kind = 'expense' limit 1;
update public.f24_deadlines set transaction_id = (select max(id) from public.transactions) where reference_year = 2041 and due_date = '2041-11-30';
select throws_ok($$select public.apply_tax_credit(2041, 'inps', 0, 0, '[]')$$, '22023', null, 'versato: non si annulla');

insert into public.installment_plans (description, total_amount, tax_type, reference_year) values ('tc_piano', 100, 'substitute_tax_advance', 2041);
insert into public.installments (plan_id, number, due_date, tax_type, reference_year, principal, interest, amount)
select id, 1, '2041-06-30', 'substitute_tax_advance', 2041, 100, 0, 100 from public.installment_plans where description = 'tc_piano';
select throws_ok($$select public.apply_tax_credit(2041, 'substitute_tax', 5, 0, '[]')$$, '22023', 'Il primo acconto è già rateizzato: il credito si scala sul secondo', 'a rate: non sul primo');
select lives_ok($$select public.apply_tax_credit(2041, 'substitute_tax', 0, 5, '[]')$$, 'sul secondo sì');
select throws_ok($$insert into public.tax_credits (year, tax, manual_amount) values (2042, 'inps', -1)$$, '23514', null, 'credito a mano negativo');

set local role anon;
select throws_ok($$select * from public.tax_credits$$, '42501', null, 'anon non legge');
select throws_ok($$select public.apply_tax_credit(2041, 'inps', 0, 0, '[]')$$, '42501', null, 'anon non chiama');
select * from finish();
rollback;
