begin;
select plan(9);

insert into public.accounts (name) values ('pa_conto');
insert into public.macro_areas (name) values ('pa_area');
insert into public.budget_items (macro_area_id, name, kind)
  select id, 'pa_voce', 'expense' from public.macro_areas where name = 'pa_area';
insert into public.categories (budget_item_id, name)
  select id, 'pa_cat' from public.budget_items where name = 'pa_voce';
-- Ricorrenza finita: la voce si può archiviare.
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date, end_date)
  select 'pa_finita', c.budget_item_id, c.id, a.id, 10, 'monthly', current_date - 90, current_date - 30
    from public.categories c, public.accounts a where c.name = 'pa_cat' and a.name = 'pa_conto';
update public.budget_items set archived = true where name = 'pa_voce';

select throws_ok($$ update public.recurrences set end_date = current_date + 30 where name = 'pa_finita' $$,
  '22023', 'Ricorrenza su una categoria, voce o macro-area archiviata', 'non si prolunga');
select throws_ok($$ update public.recurrences set end_date = null where name = 'pa_finita' $$, '22023', null, 'non si riapre');
select throws_ok($$ insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date)
  select 'pa_nuova', budget_item_id, category_id, account_id, 10, 'monthly', current_date from public.recurrences where name = 'pa_finita' $$,
  '22023', null, 'non se ne creano di nuove');
select lives_ok($$ update public.recurrences set name = 'pa_finita', base_amount = 12, end_date = end_date where name = 'pa_finita' $$,
  'nome e importo restano modificabili');
select lives_ok($$ update public.recurrences set archived = true where name = 'pa_finita' $$, 'si può archiviare');
select throws_ok($$ update public.recurrences set archived = false where name = 'pa_finita' $$, '22023', null, 'non si ripristina');

update public.budget_items set archived = false where name = 'pa_voce';
update public.macro_areas set archived = true where name = 'pa_area';
select throws_ok($$ update public.recurrences set archived = false where name = 'pa_finita' $$, '22023', null, 'macro-area archiviata');
update public.macro_areas set archived = false where name = 'pa_area';
select lives_ok($$ update public.recurrences set archived = false, end_date = null where name = 'pa_finita' $$, 'ripristinata la voce, riparte');
select ok(not has_function_privilege('anon', 'public.prevent_recurrence_on_archived()', 'execute'), 'anon non la esegue');

select * from finish();
rollback;
