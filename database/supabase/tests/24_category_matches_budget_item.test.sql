-- pgTAP del vincolo categoria/voce su movimenti e righe di budget. Esegui con `npx supabase test db`, da database/.
-- Transazione annullata: non lascia dati.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select hasnt_function('public', 'reclassify_category_history', 'la funzione inutilizzata è stata rimossa');

-- Fixture: voci A e B di uscita; categoria t_luce (con storico e ricorrenza) e t_gas su A, t_altro su B.
insert into public.macro_areas (name) values ('t_macro');
insert into public.budget_items (macro_area_id, name, kind)
  select m.id, v.name, 'expense' from public.macro_areas m, (values ('t_a'), ('t_b')) as v(name) where m.name = 't_macro';
insert into public.categories (budget_item_id, name)
  select i.id, v.name from public.budget_items i, (values ('t_luce', 't_a'), ('t_gas', 't_a'), ('t_altro', 't_b')) as v(name, item)
   where i.name = v.item;
insert into public.accounts (name) values ('t_acc'), ('t_acc2');

create function pg_temp.item(n text) returns bigint language sql as $$ select id from public.budget_items where name = n $$;
create function pg_temp.cat(n text) returns bigint language sql as $$ select id from public.categories where name = n $$;
create function pg_temp.acc(n text) returns bigint language sql as $$ select id from public.accounts where name = n $$;
-- Quante righe con categoria hanno una voce diversa da quella della categoria.
create function pg_temp.mismatches() returns bigint language sql as $$
  select (select count(*) from public.transactions x join public.categories c on c.id = x.category_id where c.budget_item_id <> x.budget_item_id)
       + (select count(*) from public.budget_entries x join public.categories c on c.id = x.category_id where c.budget_item_id <> x.budget_item_id)
       + (select count(*) from public.recurrences x join public.categories c on c.id = x.category_id where c.budget_item_id <> x.budget_item_id)
$$;

-- Movimenti
select throws_ok($$insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id)
  values ('expense', '2026-01-01', 1, pg_temp.acc('t_acc'), pg_temp.cat('t_luce'), pg_temp.item('t_b'))$$,
  '23503', null, 'movimento con categoria di un''altra voce rifiutato');
select lives_ok($$insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
  select 'expense', make_date(2025, 1, 1) + g, 10, pg_temp.acc('t_acc'), pg_temp.cat('t_luce'), pg_temp.item('t_a'), 't_storico'
    from generate_series(1, 300) g$$, 'movimenti coerenti accettati');
select lives_ok($$insert into public.transactions (type, transaction_date, amount, account_id, destination_account_id)
  values ('transfer', '2026-01-01', 1, pg_temp.acc('t_acc'), pg_temp.acc('t_acc2'))$$, 'trasferimento senza categoria accettato');
select throws_ok($$update public.transactions set budget_item_id = pg_temp.item('t_b') where comment = 't_storico'$$,
  '23503', null, 'cambiare solo la voce di un movimento rifiutato');
select throws_ok($$update public.transactions set category_id = pg_temp.cat('t_altro') where comment = 't_storico'$$,
  '23503', null, 'cambiare solo la categoria di un movimento rifiutato');
select lives_ok($$update public.transactions set category_id = pg_temp.cat('t_altro'), budget_item_id = pg_temp.item('t_b')
  where id = (select min(id) from public.transactions where comment = 't_storico')$$, 'cambiarle insieme è permesso');
update public.transactions set category_id = pg_temp.cat('t_luce'), budget_item_id = pg_temp.item('t_a') where comment = 't_storico';

-- Righe di budget
select throws_ok($$insert into public.budget_entries (budget_item_id, category_id, year, month, amount)
  values (pg_temp.item('t_b'), pg_temp.cat('t_luce'), 2026, 1, 1)$$, '23503', null, 'riga di budget con categoria di un''altra voce rifiutata');
select lives_ok($$insert into public.budget_entries (budget_item_id, category_id, year, month, amount)
  values (pg_temp.item('t_a'), pg_temp.cat('t_luce'), 2026, 1, 50), (pg_temp.item('t_a'), null, 2026, 1, 70)$$,
  'righe coerenti o senza categoria accettate');
select throws_ok($$update public.budget_entries set budget_item_id = pg_temp.item('t_b') where category_id = pg_temp.cat('t_luce')$$,
  '23503', null, 'cambiare solo la voce di una riga di budget rifiutato');
select throws_ok($$delete from public.categories where id = pg_temp.cat('t_luce')$$, '23503', null, 'categoria usata non eliminabile');

-- Ricorrenza con una scadenza già registrata e una futura, poi spostamento della categoria con tutto il collegato.
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date)
  values ('t_rata', pg_temp.item('t_a'), pg_temp.cat('t_luce'), pg_temp.acc('t_acc'), 12, 'monthly', '2026-01-05');
select public.apply_recurrence((select id from public.recurrences where name = 't_rata'), array['2026-01-05', '2026-02-05']::date[]);
select is(public.register_due_recurrence_transactions('2026-01-31'), 1, 'registrata la scadenza maturata');

select lives_ok($$select public.move_category(pg_temp.cat('t_luce'), pg_temp.item('t_b'))$$, 'Sposta funziona col vincolo');
select is((select count(*)::int from public.transactions where category_id = pg_temp.cat('t_luce') and budget_item_id = pg_temp.item('t_b')), 301,
  'tutti i movimenti seguono, anche quello registrato dalla ricorrenza');
select is((select count(*)::int from public.budget_entries where category_id = pg_temp.cat('t_luce') and budget_item_id = pg_temp.item('t_b')), 3,
  'tutte le righe di budget della categoria seguono, scadenze comprese');
select is((select budget_item_id from public.budget_entries where amount = 70), pg_temp.item('t_a'), 'la riga senza categoria resta');
select is((select budget_item_id from public.recurrences where name = 't_rata'), pg_temp.item('t_b'), 'la ricorrenza segue');
select is(pg_temp.mismatches(), 0::bigint, 'nessuna incoerenza dopo lo spostamento');
select is(public.register_due_recurrence_transactions('2026-02-28'), 1, 'la scadenza successiva si registra dopo lo spostamento');
select is(public.apply_recurrence((select id from public.recurrences where name = 't_rata'), array['2026-03-05'::date]), 1,
  'nuove scadenze dopo lo spostamento');

-- Cambio di categoria della ricorrenza: le registrate restano, le altre seguono.
select lives_ok($$update public.recurrences set category_id = pg_temp.cat('t_gas'), budget_item_id = pg_temp.item('t_a') where name = 't_rata'$$,
  'cambio di categoria della ricorrenza');
select is(pg_temp.mismatches(), 0::bigint, 'nessuna incoerenza dopo il cambio della ricorrenza');

-- Anche un cambio diretto della voce di una categoria trascina il collegato.
update public.categories set budget_item_id = pg_temp.item('t_a') where id = pg_temp.cat('t_luce');
select is(pg_temp.mismatches(), 0::bigint, 'nessuna incoerenza dopo un update diretto della categoria');

-- Come utente autenticato (RLS) lo spostamento trascina tutto allo stesso modo.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok($$select public.move_category(pg_temp.cat('t_luce'), pg_temp.item('t_b'))$$, 'Sposta da utente autenticato');
select is((select count(*)::int from public.transactions where category_id = pg_temp.cat('t_luce') and budget_item_id <> pg_temp.item('t_b')), 0,
  'movimenti spostati anche con RLS');
select lives_ok($$select public.ai_context('2026-12-31')$$, 'il contesto IA si calcola');
reset role;

select * from finish();
rollback;
