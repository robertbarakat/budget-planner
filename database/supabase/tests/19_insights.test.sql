-- Analisi IA annuali: vincoli, una riga per anno e permessi.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

select ok((select relrowsecurity from pg_class where oid = 'public.insights'::regclass), 'RLS attiva su insights');
select policies_are('public', 'insights', array['insights_owner'], 'una sola policy: insights_owner');

-- Vincoli
select lives_ok($$insert into public.insights (year, payload) values (2026, '{"summary":"ok","items":[]}')$$, 'anno valido e payload oggetto');
select throws_ok($$insert into public.insights (year, payload) values (1999, '{}')$$, '23514', null, 'l''anno deve essere tra 2000 e 2100');
select throws_ok($$insert into public.insights (year, payload) values (2025, '[]')$$, '23514', null, 'il payload deve essere un oggetto');
select throws_ok($$insert into public.insights (year, payload) values (2024, 'null')$$, '23514', null, 'il payload non può essere null JSON');
select throws_ok($$insert into public.insights (year, payload) values (2023, jsonb_build_object('a', (select string_agg(md5(i::text), '') from generate_series(1, 3000) i)))$$,
  '23514', null, 'il payload non supera 32 KB');
select throws_ok($$insert into public.insights (year, payload) values (2026, '{}')$$, '23505', null, 'un solo record per anno');
select lives_ok($$insert into public.insights (year, payload) values (2026, '{"summary":"nuovo"}') on conflict (year) do update set payload = excluded.payload$$, 'lo stesso anno si aggiorna con upsert');
select is((select count(*)::int from public.insights), 1, 'dopo l''upsert resta una riga');
select is((select payload->>'summary' from public.insights where year = 2026), 'nuovo', 'il contenuto è stato sostituito');

-- Permessi: anon niente, authenticated lettura e scrittura
set local role anon;
select throws_ok($$select * from public.insights$$, '42501', null, 'anon non legge insights');
select throws_ok($$insert into public.insights (year, payload) values (2027, '{}')$$, '42501', null, 'anon non scrive insights');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.insights), 1, 'authenticated legge insights');
select lives_ok($$insert into public.insights (year, payload) values (2027, '{}')$$, 'authenticated scrive insights');
reset role;

select * from finish();
rollback;
