begin;
select plan(9);

insert into public.installment_plans (id, description, total_amount, tax_type, reference_year) overriding system value values (9001, 'Prova', 1431.98, 'inps_advance', 2031);
insert into public.installments (id, plan_id, number, due_date, tax_type, reference_year, principal, interest, amount) overriding system value values
  (9001, 9001, 5, '2031-10-30', 'inps_advance', 2031, 831.98, 9.73, 841.71),
  (9002, 9001, 5, '2031-10-30', 'substitute_tax_advance', 2031, 600, 7.02, 607.02);
insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, installment_id)
  select reference_year, tax_type, due_date, amount, id from public.installments where plan_id = 9001;

select lives_ok($$select public.edit_installment_rate('[{"id":9001,"principal":900,"interest":10.53,"interest_manual":false}]')$$, 'salva il nuovo capitale della rata');
select results_eq($$select principal, interest, amount from public.installments where id = 9001$$, $$values (900.00::numeric, 10.53::numeric, 910.53::numeric)$$, 'capitale, interessi e totale');
select results_eq($$select is_principal_manual, is_interest_manual from public.installments where id = 9001$$, $$values (true, false)$$, 'il capitale risulta scritto a mano');
select results_eq($$select amount, is_amount_manual from public.f24_deadlines where installment_id = 9001$$, $$values (910.53::numeric, true)$$, 'la scadenza F24 segue');
select results_eq($$select total_amount from public.installment_plans where id = 9001$$, $$values (1500.00::numeric)$$, 'il totale della rateizzazione segue il capitale');
select results_eq($$select amount from public.installments where id = 9002$$, $$values (607.02::numeric)$$, 'le altre righe non cambiano');

update public.f24_deadlines set transaction_id = null where false;
insert into public.accounts (id, name) overriding system value values (9001, 'Conto prova rata');
insert into public.transactions (id, type, transaction_date, amount, account_id, budget_item_id, category_id)
  overriding system value
  select 9001, 'expense', '2031-10-30', 607.02, 9001, c.budget_item_id, c.id from public.categories c join public.budget_items b on b.id = c.budget_item_id where b.kind = 'expense' limit 1;
update public.f24_deadlines set transaction_id = 9001 where installment_id = 9002;

select throws_ok($$select public.edit_installment_rate('[{"id":9001,"principal":950,"interest":11.12,"interest_manual":false},{"id":9002,"principal":700,"interest":8.19,"interest_manual":false}]')$$, '22023', 'Quella rata è già versata: non si modifica', 'una riga versata blocca tutto il salvataggio');
select results_eq($$select principal from public.installments where id = 9001$$, $$values (900.00::numeric)$$, 'o tutto o niente');
select results_eq($$select prosecdef from pg_proc where proname = 'edit_installment_rate'$$, $$values (false)$$, 'security invoker');

select * from finish();
rollback;
