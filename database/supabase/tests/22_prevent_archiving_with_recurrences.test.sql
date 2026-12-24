begin;
select plan(8);

insert into public.accounts (name) values ('ar_conto');
insert into public.macro_areas (name) values ('ar_area'), ('ar_libera');
insert into public.budget_items (macro_area_id, name, kind)
  select id, 'ar_voce', 'expense' from public.macro_areas where name = 'ar_area';
insert into public.budget_items (macro_area_id, name, kind)
  select id, 'ar_vuota', 'expense' from public.macro_areas where name = 'ar_libera';
insert into public.categories (budget_item_id, name)
  select id, 'ar_cat' from public.budget_items where name = 'ar_voce';
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date)
  select 'ar_rata', c.budget_item_id, c.id, a.id, 10, 'monthly', current_date
    from public.categories c, public.accounts a where c.name = 'ar_cat' and a.name = 'ar_conto';

select throws_ok($$ update public.budget_items set archived = true where name = 'ar_voce' $$,
  '23503', 'Ci sono ricorrenze in corso: ar_rata', 'voce con ricorrenza in corso: bloccata');
select throws_ok($$ update public.macro_areas set archived = true where name = 'ar_area' $$,
  '23503', 'Ci sono ricorrenze in corso: ar_rata', 'macro-area con ricorrenza in corso: bloccata');
select lives_ok($$ update public.budget_items set archived = true where name = 'ar_vuota' $$, 'voce senza ricorrenze');
select lives_ok($$ update public.macro_areas set archived = true where name = 'ar_libera' $$, 'macro-area senza ricorrenze');

-- Finita ma con una scadenza ancora da registrare: resta in corso.
update public.recurrences set start_date = current_date - 60, end_date = current_date - 30 where name = 'ar_rata';
select public.apply_recurrence((select id from public.recurrences where name = 'ar_rata'), array[current_date - 30]);
select throws_ok($$ update public.budget_items set archived = true where name = 'ar_voce' $$,
  '23503', null, 'scadenza non registrata: bloccata');

update public.recurrences set archived = true where name = 'ar_rata';
select lives_ok($$ update public.budget_items set archived = true where name = 'ar_voce' $$, 'ricorrenza archiviata: la voce si archivia');
select lives_ok($$ update public.macro_areas set archived = true where name = 'ar_area' $$, 'e anche la macro-area');
select ok(not has_function_privilege('anon', 'public.prevent_archiving_with_recurrences()', 'execute'), 'anon non la esegue');

select * from finish();
rollback;
