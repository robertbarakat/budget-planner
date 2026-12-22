-- pgTAP di move_category. Esegui con `npx supabase test db`, da database/. Transazione annullata: non lascia dati.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select has_function('public', 'move_category', array['bigint', 'bigint'], 'esiste la funzione move_category');

-- Fixture: voci A e B di uscita, una di entrata, una archiviata, una fiscale con una sola categoria.
insert into public.macro_areas (name) values ('t_macro');
insert into public.budget_items (macro_area_id, name, kind, archived, tax_role)
  select m.id, v.name, v.kind::public.budget_item_kind, v.archived, v.role::public.tax_role
    from public.macro_areas m,
         (values ('t_a', 'expense', false, null), ('t_b', 'expense', false, null), ('t_in', 'income', false, null),
                 ('t_old', 'expense', true, null), ('t_tax', 'expense', false, 'inps_interest')) as v(name, kind, archived, role)
   where m.name = 't_macro';
insert into public.categories (budget_item_id, name, sort_order)
  select i.id, v.name, v.ord from public.budget_items i,
    (values ('t_netflix', 't_a', 0), ('t_bar', 't_a', 1), ('t_other', 't_b', 4), ('t_taxcat', 't_tax', 0)) as v(name, item, ord)
   where i.name = v.item;
insert into public.accounts (name) values ('t_acc');
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
  select 'expense', v.d::date, 10, a.id, c.id, c.budget_item_id, v.k
    from public.accounts a, public.categories c,
         (values ('2025-01-15', 't_netflix', 'n_old'), ('2026-03-10', 't_netflix', 'n_new'), ('2026-03-12', 't_bar', 'bar')) as v(d, cat, k)
   where a.name = 't_acc' and c.name = v.cat;
-- La ricorrenza "rata" sta in t_netflix pur chiamandosi diversamente; "t_netflix" (omonima) sta in t_bar.
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date)
  select v.name, c.budget_item_id, c.id, a.id, 12, 'monthly', '2026-01-05'
    from public.categories c, public.accounts a, (values ('T_Netflix', 't_netflix'), ('t_altro', 't_bar')) as v(name, cat)
   where c.name = v.cat and a.name = 't_acc';
select public.apply_recurrence((select id from public.recurrences where name = 'T_Netflix'), array['2026-04-05'::date]);
select public.apply_recurrence((select id from public.recurrences where name = 't_altro'), array['2026-04-05'::date]);
insert into public.budget_entries (budget_item_id, category_id, year, month, amount, source)
  select c.budget_item_id, c.id, 2026, 5, 7, 'manual' from public.categories c where c.name = 't_netflix';
insert into public.budget_entries (budget_item_id, year, month, amount, source)
  select id, 2026, 6, 99, 'manual' from public.budget_items where name = 't_a';

create function pg_temp.item(n text) returns bigint language sql as $$ select id from public.budget_items where name = n $$;
create function pg_temp.cat(n text) returns bigint language sql as $$ select id from public.categories where name = n $$;

select throws_ok($$select public.move_category(pg_temp.cat('t_netflix'), pg_temp.item('t_in'))$$, '22023', null, 'tipo diverso rifiutato');
select throws_ok($$select public.move_category(pg_temp.cat('t_netflix'), pg_temp.item('t_old'))$$, '22023', null, 'destinazione archiviata rifiutata');
select throws_ok($$select public.move_category(pg_temp.cat('t_taxcat'), pg_temp.item('t_b'))$$, '22023', null, 'ultima categoria fiscale rifiutata');
select throws_ok($$select public.move_category(-1, pg_temp.item('t_b'))$$, '23503', null, 'categoria inesistente');
select throws_ok($$select public.move_category(pg_temp.cat('t_netflix'), -1)$$, '23503', null, 'voce inesistente');
select throws_ok($$select public.move_category(null, 1)$$, '22023', null, 'null rifiutato');

select lives_ok($$select public.move_category(pg_temp.cat('t_netflix'), pg_temp.item('t_b'))$$, 'spostamento riuscito');
select is((select budget_item_id from public.categories where name = 't_netflix'), pg_temp.item('t_b'), 'la categoria è sulla nuova voce');
select is((select sort_order from public.categories where name = 't_netflix'), 5, 'va in fondo alla nuova voce');
select is((select count(*)::int from public.transactions where comment like 'n\_%' and budget_item_id = pg_temp.item('t_b')), 2, 'tutto lo storico segue');
select is((select budget_item_id from public.transactions where comment = 'bar'), pg_temp.item('t_a'), 'le altre categorie restano');
select is((select count(*)::int from public.budget_entries where category_id = pg_temp.cat('t_netflix') and budget_item_id = pg_temp.item('t_b')), 2,
  'il budget della categoria segue, scadenze comprese');
select is((select budget_item_id from public.recurrences where name = 'T_Netflix'), pg_temp.item('t_b'), 'la ricorrenza della categoria segue');
select is((select e.budget_item_id from public.budget_entries e join public.recurrence_occurrences o on o.budget_entry_id = e.id
            join public.recurrences r on r.id = o.recurrence_id where r.name = 'T_Netflix'), pg_temp.item('t_b'), 'e anche il suo budget');
select is((select budget_item_id from public.recurrences where name = 't_altro'), pg_temp.item('t_a'), 'le altre ricorrenze restano');
select is((select e.budget_item_id from public.budget_entries e join public.recurrence_occurrences o on o.budget_entry_id = e.id
            join public.recurrences r on r.id = o.recurrence_id where r.name = 't_altro'), pg_temp.item('t_a'), 'col loro budget');
select is((select budget_item_id from public.budget_entries where amount = 99 and year = 2026 and month = 6), pg_temp.item('t_a'), 'il budget senza categoria resta');

set local role anon;
select throws_ok($$select public.move_category(1, 1)$$, '42501', null, 'anon non può chiamare la funzione');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok($$select public.move_category(pg_temp.cat('t_netflix'), pg_temp.item('t_a'))$$, 'authenticated può spostare');
reset role;
select is((select count(*)::int from public.transactions where comment like 'n\_%' and budget_item_id = pg_temp.item('t_a')), 2, 'e tornare indietro');

-- Rinominare e spostare: la scadenza successiva si registra nella categoria giusta.
update public.categories set name = 't_rinominata' where name = 't_netflix';
select public.move_category(pg_temp.cat('t_rinominata'), pg_temp.item('t_b'));
select public.register_due_recurrence_transactions('2026-04-05');
select is((select t.category_id from public.transactions t where t.comment = 'T_Netflix'), pg_temp.cat('t_rinominata'), 'categoria giusta dopo rinomina e spostamento');
select is((select t.budget_item_id from public.transactions t where t.comment = 'T_Netflix'), pg_temp.item('t_b'), 'voce giusta');

select throws_ok($$update public.recurrences set budget_item_id = pg_temp.item('t_a') where name = 'T_Netflix'$$, '23503', null,
  'una categoria di un''altra voce è impossibile');
select throws_ok($$update public.categories set archived = true where name = 't_rinominata'$$, '23503', null,
  'categoria usata da una ricorrenza in corso: non si archivia');

-- Cambiando categoria alla ricorrenza, le scadenze non registrate la seguono.
select public.apply_recurrence((select id from public.recurrences where name = 'T_Netflix'), array['2027-04-05'::date]);
update public.recurrences set category_id = pg_temp.cat('t_bar'), budget_item_id = pg_temp.item('t_a') where name = 'T_Netflix';
select is((select e.category_id from public.budget_entries e where e.year = 2027), pg_temp.cat('t_bar'), 'la scadenza futura segue');

select * from finish();
rollback;
