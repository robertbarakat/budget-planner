-- Analisi IA mensili: vincoli, una riga per mese, memoria e permessi.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select ok((select relrowsecurity from pg_class where oid = 'public.insights'::regclass), 'RLS attiva su insights');
select policies_are('public', 'insights', array['insights_owner'], 'una sola policy: insights_owner');
select ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'insights' and column_name = 'year'), 'la colonna year non esiste più');

-- Vincoli
select lives_ok($$insert into public.insights (month, payload) values ('2026-10-01', '{"summary":"ok","items":[]}')$$, 'primo giorno del mese e payload oggetto');
select is((select memory from public.insights where month = '2026-10-01'), '{}'::jsonb, 'la memoria parte vuota');
select throws_ok($$insert into public.insights (month, payload) values ('2026-10-15', '{}')$$, '23514', null, 'il mese deve essere il primo giorno');
select throws_ok($$insert into public.insights (month, payload) values ('2026-09-01', '[]')$$, '23514', null, 'il payload deve essere un oggetto');
select throws_ok($$insert into public.insights (month, payload) values ('2026-08-01', 'null')$$, '23514', null, 'il payload non può essere null JSON');
select throws_ok($$insert into public.insights (month, payload, memory) values ('2026-07-01', '{}', '[]')$$, '23514', null, 'la memoria deve essere un oggetto');
select throws_ok($$insert into public.insights (month, payload) values ('2026-06-01', jsonb_build_object('a', (select string_agg(md5(i::text), '') from generate_series(1, 5000) i)))$$,
  '23514', null, 'il payload non supera 128 KB');
select lives_ok($$insert into public.insights (month, payload) values ('2026-04-01', jsonb_build_object('a', (select string_agg(md5(i::text), '') from generate_series(1, 1500) i)))$$, 'un payload da circa 48 KB è accettato');
delete from public.insights where month = '2026-04-01';
select throws_ok($$insert into public.insights (month, payload, memory) values ('2026-05-01', '{}', jsonb_build_object('a', (select string_agg(md5(i::text), '') from generate_series(1, 3000) i)))$$,
  '23514', null, 'la memoria non supera 32 KB');
select throws_ok($$insert into public.insights (month, payload) values ('2026-10-01', '{}')$$, '23505', null, 'un solo record per mese');
select lives_ok($$insert into public.insights (month, payload, memory) values ('2026-10-01', '{"summary":"nuovo"}', '{"follow_ups":["a"]}') on conflict (month) do update set payload = excluded.payload, memory = excluded.memory$$, 'lo stesso mese si aggiorna con upsert');
select is((select count(*)::int from public.insights), 1, 'dopo l''upsert resta una riga');
select is((select memory->'follow_ups'->>0 from public.insights where month = '2026-10-01'), 'a', 'la memoria è stata sostituita');
select lives_ok($$insert into public.insights (month, payload) values ('2026-11-01', '{}')$$, 'il mese dopo è una riga nuova');

-- Permessi: anon niente, authenticated lettura e scrittura
set local role anon;
select throws_ok($$select * from public.insights$$, '42501', null, 'anon non legge insights');
select throws_ok($$insert into public.insights (month, payload) values ('2026-12-01', '{}')$$, '42501', null, 'anon non scrive insights');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.insights), 2, 'authenticated legge insights');
select lives_ok($$insert into public.insights (month, payload) values ('2026-12-01', '{}')$$, 'authenticated scrive insights');
reset role;

select * from finish();
rollback;
