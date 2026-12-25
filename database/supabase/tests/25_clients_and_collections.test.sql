-- Anagrafica clienti e incassi: scheda cliente, incasso, aggancio, chiusura del mese, blocchi e permessi.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Dati di prova (scenario di riferimento, 280 €/giorno, in anni lontani per non toccare altro)
insert into public.accounts (name) values ('cc_conto');
insert into public.macro_areas (name, is_professional, sort_order) values ('cc_pro', true, -100);
insert into public.macro_areas (name) values ('cc_altro');
insert into public.budget_items (macro_area_id, name, kind) select id, 'cc_spesa', 'expense' from public.macro_areas where name = 'cc_altro';
insert into public.categories (budget_item_id, name) select id, 'cc_spesa_cat' from public.budget_items where name = 'cc_spesa';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
set local role authenticated;

-- 1. Scheda cliente e 4. create_client -----------------------------------------------------------
select lives_ok($$select public.create_client('  cc_cliente ', 280, '2035-03-31')$$, 'create_client riesce');
select is((select kind::text from public.budget_items where name = 'cc_cliente'), 'income', 'voce di entrata, nome senza spazi');
select is((select m.name from public.budget_items b join public.macro_areas m on m.id = b.macro_area_id where b.name = 'cc_cliente'), 'cc_pro', 'nella macro-area professionale');
select is((select count(*)::int from public.categories c join public.budget_items b on b.id = c.budget_item_id where b.name = 'cc_cliente' and c.name = 'cc_cliente'), 1, 'categoria con lo stesso nome');
select results_eq($$select usual_daily_rate, active_until from public.clients c join public.budget_items b on b.id = c.budget_item_id where b.name = 'cc_cliente'$$,
  $$values (280.00::numeric(10,2), '2035-03-31'::date)$$, 'scheda con tariffa e fine contratto');
select throws_ok($$select public.create_client('   ')$$, '22023', 'Il nome del cliente è obbligatorio', 'nome obbligatorio');
select throws_ok($$select public.create_client('CC_CLIENTE')$$, '22023', 'Esiste già una voce o una categoria con il nome «CC_CLIENTE»', 'nome doppio rifiutato');
select throws_ok($$select public.create_client('cc_spesa_cat')$$, '22023', 'Esiste già una voce o una categoria con il nome «cc_spesa_cat»', 'nome di categoria già usato: rifiutato');
select is((select count(*)::int from public.budget_items where name = 'cc_spesa_cat'), 0, 'e non resta una voce a metà');
select throws_ok($$select public.create_client('cc_neg', -1)$$, '23514', null, 'tariffa negativa rifiutata');
select is((select count(*)::int from public.budget_items where name = 'cc_neg'), 0, 'niente voce a metà');
select lives_ok($$select public.create_client('cc_altro_cliente')$$, 'secondo cliente');

-- 2. Previsioni ------------------------------------------------------------------------------------
insert into public.revenue_forecasts (budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate)
select b.id, v.wy, v.wm, v.cy, v.cm, v.d, 280 from public.budget_items b,
  (values (2034,10,2034,12,22),(2034,11,2034,12,21),(2034,12,2035,2,16),(2035,1,2035,3,17),(2035,2,2035,4,20),(2035,3,2035,5,22)) v(wy,wm,cy,cm,d)
 where b.name = 'cc_cliente';
insert into public.revenue_forecasts (budget_item_id, work_year, work_month, collection_year, collection_month, days, daily_rate)
select id, 2035, 1, 2035, 3, 1, 100 from public.budget_items where name = 'cc_altro_cliente';
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
select 'income', '2034-12-10', 6160, (select id from public.accounts where name = 'cc_conto'), c.id, c.budget_item_id, 'cc_ott'
  from public.categories c where c.name = 'cc_cliente';

create temp view cc_budget as
  select b.year::int, b.month::int, sum(b.amount) as amount from public.budget_entries b join public.budget_items i on i.id = b.budget_item_id
   where i.name = 'cc_cliente' group by 1, 2 order by 1, 2;
create temp view cc_f as
  select f.* from public.revenue_forecasts f join public.budget_items i on i.id = f.budget_item_id where i.name = 'cc_cliente';
create function pg_temp.fid(p_year int, p_month int) returns bigint language sql as $f$ select id from cc_f where work_year = p_year and work_month = p_month $f$;
create function pg_temp.acc() returns bigint language sql as $f$ select id from public.accounts where name = 'cc_conto' $f$;
create function pg_temp.cat() returns bigint language sql as $f$ select id from public.categories where name = 'cc_cliente' $f$;
create function pg_temp.tx(p_comment text) returns bigint language sql as $f$ select id from public.transactions where comment = p_comment $f$;

-- 6. Aggancio a un movimento già registrato ---------------------------------------------------------
select throws_ok($$select public.link_revenue_forecast(pg_temp.fid(2034,10), -1)$$, '22023', 'Il movimento non è un''entrata di questo cliente', 'movimento inesistente');
select throws_ok($$select public.link_revenue_forecast(null, pg_temp.tx('cc_ott'))$$, '22023', 'Previsioni non valide o già incassate', 'previsione nulla');
select lives_ok($$select public.link_revenue_forecast(pg_temp.fid(2034,10), pg_temp.tx('cc_ott'))$$, 'aggancia ottobre');
select is((select count(*)::int from public.transactions where comment = 'cc_ott'), 1, 'nessun movimento creato');
select results_eq('select * from cc_budget', $$values (2034,12,12040.00::numeric),(2035,2,4480.00),(2035,3,4760.00),(2035,4,5600.00),(2035,5,6160.00)$$, 'il budget non cambia (dic 12.040)');
select throws_ok($$select public.link_revenue_forecast(pg_temp.fid(2034,10), pg_temp.tx('cc_ott'))$$, '22023', 'Previsioni non valide o già incassate', 'già incassata: rifiutata');
select throws_ok($$select public.link_revenue_forecast(pg_temp.fid(2034,11), pg_temp.tx('cc_ott'))$$, '22023', 'Il movimento è già agganciato a un''altra previsione', 'un movimento, una sola previsione');
select throws_ok($$update public.revenue_forecasts set transaction_id = pg_temp.tx('cc_ott') where id = pg_temp.fid(2034,11)$$, '23505', null, 'anche scrivendo direttamente');

-- 9. Incassata: non si modifica né si elimina -----------------------------------------------------
select throws_ok($$update public.revenue_forecasts set days = 1 where id = pg_temp.fid(2034,10)$$, '22023', 'La previsione è già incassata: togli prima l''aggancio', 'giorni bloccati');
select throws_ok($$update public.revenue_forecasts set collection_month = 11 where id = pg_temp.fid(2034,10)$$, '22023', null, 'mese di incasso bloccato');
select throws_ok($$delete from public.revenue_forecasts where id = pg_temp.fid(2034,10)$$, '22023', null, 'eliminazione bloccata');

-- 8. Chiusura del mese ----------------------------------------------------------------------------
select throws_ok($$select public.close_month_and_move(2034, 12, jsonb_build_array(jsonb_build_object('id', pg_temp.fid(2034,11), 'year', 2034, 'month', 12)))$$, '22023', null, 'spostare nel mese che si chiude: rifiutato');
select is((select count(*)::int from public.closed_months where year = 2034), 0, 'e il mese resta aperto (tutto o niente)');
select throws_ok($$select public.close_month_and_move(2034, 12, jsonb_build_array(jsonb_build_object('id', pg_temp.fid(2034,10), 'year', 2035, 'month', 1)))$$, '22023', 'Previsione da spostare non valida', 'una incassata non si sposta');
select lives_ok($$select public.close_month_and_move(2034, 12, jsonb_build_array(jsonb_build_object('id', pg_temp.fid(2034,11), 'year', 2035, 'month', 1)))$$, 'chiude dicembre e sposta novembre');
select results_eq('select * from cc_budget', $$values (2034,12,6160.00::numeric),(2035,1,5880.00),(2035,2,4480.00),(2035,3,4760.00),(2035,4,5600.00),(2035,5,6160.00)$$, 'i 5.880 stanno solo in gennaio: dic 6.160');
select throws_ok($$update public.revenue_forecasts set collection_year = 2034, collection_month = 12 where id = pg_temp.fid(2035,1)$$, '22023', 'Il mese scelto è chiuso', 'spostare in un mese chiuso: rifiutato');
select lives_ok($$select public.close_month_and_move(2034, 12, '[]')$$, 'richiudere non dà errore');
delete from public.closed_months where year = 2034 and month = 12;
select results_eq($$select amount from cc_budget where year = 2034 and month = 12$$, $$values (6160.00::numeric)$$, 'riaperto: i 5.880 non tornano a dicembre');
select lives_ok($$select public.close_month_and_move(2034, 12, '[]')$$, 'richiude');
-- Cambiare il mese di una previsione aperta rimasta in un mese chiuso: l'importo esce da quella riga.
select lives_ok($$select public.close_month_and_move(2035, 4, '[]')$$, 'chiude aprile senza spostare');
select lives_ok($$update public.revenue_forecasts set collection_month = 6 where id = pg_temp.fid(2035,2)$$, 'poi la sposta a giugno');
select results_eq($$select month, amount from cc_budget where year = 2035 and month in (4, 6) order by 1$$, $$values (6, 5600.00::numeric)$$, 'esce da aprile, entra in giugno');
select lives_ok($$update public.revenue_forecasts set collection_month = 4 where id = pg_temp.fid(2035,2) and false$$, 'niente');
delete from public.closed_months where year = 2035 and month = 4;
update public.revenue_forecasts set collection_month = 4 where id = pg_temp.fid(2035,2);
create temp table cc_before as select * from cc_budget;

-- 5. collect_revenue: rifiuti ---------------------------------------------------------------------
create function pg_temp.line(p_id bigint, p_amount numeric, p_comment text default null) returns jsonb language sql as
  $f$ select jsonb_build_object('id', p_id, 'amount', p_amount, 'comment', p_comment) $f$;
create function pg_temp.collect(p_date date, variadic p_lines jsonb[]) returns bigint[] language sql as
  $f$ select public.collect_revenue(p_date, pg_temp.acc(), pg_temp.cat(), to_jsonb(p_lines)) $f$;
select throws_ok($$select public.collect_revenue('2035-01-28', pg_temp.acc(), pg_temp.cat(), '[]')$$, '22023', 'Previsioni non valide o già incassate', 'lista vuota');
select throws_ok($$select public.collect_revenue('2035-01-28', pg_temp.acc(), pg_temp.cat(), null)$$, '22023', null, 'lista nulla');
select throws_ok($$select pg_temp.collect('2035-01-28', pg_temp.line(pg_temp.fid(2034,11), 1), pg_temp.line(pg_temp.fid(2034,11), 1))$$, '22023', null, 'doppioni');
select throws_ok($$select pg_temp.collect('2035-01-28', pg_temp.line(pg_temp.fid(2034,11), 1), pg_temp.line((select f.id from public.revenue_forecasts f join public.budget_items i on i.id = f.budget_item_id where i.name = 'cc_altro_cliente'), 1))$$, '22023', 'Le previsioni devono essere dello stesso cliente', 'clienti diversi');
select throws_ok($$select pg_temp.collect('2035-01-28', pg_temp.line(pg_temp.fid(2034,11), 5880), pg_temp.line(pg_temp.fid(2034,12), 0))$$, '22023', 'L''importo deve essere maggiore di zero', 'un importo a zero');
select throws_ok($$select pg_temp.collect(null, pg_temp.line(pg_temp.fid(2034,11), 1))$$, '22023', 'Data, conto e categoria sono obbligatori', 'senza data');
select throws_ok($$select public.collect_revenue('2035-01-28', pg_temp.acc(), (select id from public.categories where name = 'cc_altro_cliente'), jsonb_build_array(pg_temp.line(pg_temp.fid(2034,11), 1)))$$, '22023', 'La categoria non è di questo cliente', 'categoria di un''altra voce');
select throws_ok($$select public.collect_revenue('2035-01-28', -1, pg_temp.cat(), jsonb_build_array(pg_temp.line(pg_temp.fid(2034,11), 1)))$$, '23503', null, 'conto inesistente');
select is((select count(*)::int from public.transactions where transaction_date = '2035-01-28'), 0, 'nessun movimento dopo i rifiuti');

-- 5. collect_revenue: novembre e dicembre insieme, due movimenti --------------------------------------
select is(cardinality(pg_temp.collect('2035-01-28', pg_temp.line(pg_temp.fid(2034,11), 5880, 'cc_nov'), pg_temp.line(pg_temp.fid(2034,12), 4480, 'cc_dic'))), 2, 'incasso di due previsioni: due movimenti');
select results_eq($$select type::text, amount, comment from public.transactions where transaction_date = '2035-01-28' order by amount$$,
  $$values ('income', 4480.00::numeric(12,2), 'cc_dic'), ('income', 5880.00::numeric(12,2), 'cc_nov')$$, '4.480 e 5.880, ognuno col suo commento');
select results_eq($$select f.work_month::int, t.amount from cc_f f join public.transactions t on t.id = f.transaction_id where f.work_year = 2034 and f.work_month in (11, 12) order by 1$$,
  $$values (11, 5880.00::numeric(12,2)), (12, 4480.00)$$, 'ogni previsione sul suo movimento');
select results_eq('select * from cc_budget', 'select * from cc_before', 'l''incasso in un altro mese non cambia le righe di budget');
select results_eq($$select collection_year::int, collection_month::int from cc_f where work_year = 2034 and work_month = 12$$, $$values (2035, 2)$$, 'la previsione resta nel mese previsto');
select throws_ok($$select pg_temp.collect('2035-01-28', pg_temp.line(pg_temp.fid(2034,11), 5880))$$, '22023', 'Previsioni non valide o già incassate', 'secondo incasso rifiutato');

-- 7. Il movimento agganciato cambia ----------------------------------------------------------------
update public.transactions set transaction_date = '2035-04-03' where id = pg_temp.tx('cc_nov');
select results_eq('select * from cc_budget', 'select * from cc_before', 'cambiare la data del movimento non sposta nulla');
select results_eq($$select work_month::int, collection_month::int from cc_f where work_year = 2034 and work_month in (11, 12) order by 1$$, $$values (11, 1), (12, 2)$$, 'i mesi previsti restano');
select throws_ok($$update public.revenue_forecasts set collection_month = 3 where id = pg_temp.fid(2034,11)$$, '22023', null, 'incassata: il mese non si cambia');
update public.transactions set amount = 5000, comment = 'cc_nov2' where id = pg_temp.tx('cc_nov');
select ok((select transaction_id = pg_temp.tx('cc_nov2') from cc_f where work_year = 2034 and work_month = 11), 'cambiare importo o commento non toglie l''aggancio');

-- 7b. move_category con incassi agganciati: bloccato
select throws_ok($$select public.move_category(pg_temp.cat(), (select id from public.budget_items where name = 'cc_altro_cliente'))$$, '22023',
  'La categoria ha incassi agganciati a previsioni: togli prima l''aggancio nella scheda del cliente', 'spostare la categoria è bloccato');
select lives_ok($$select public.move_category((select id from public.categories where name = 'cc_altro_cliente'), (select id from public.budget_items where name = 'cc_cliente'))$$, 'una categoria senza incassi agganciati si sposta');

update public.transactions set budget_item_id = (select id from public.budget_items where name = 'cc_spesa'), category_id = (select id from public.categories where name = 'cc_spesa_cat'), type = 'expense' where id = pg_temp.tx('cc_nov2');
select ok((select transaction_id is null and collection_month = 1 from cc_f where work_year = 2034 and work_month = 11), 'non è più un''entrata del cliente: previsione aperta');
select ok((select transaction_id is not null from cc_f where work_year = 2034 and work_month = 12), 'l''altra resta incassata');

delete from public.transactions where id = pg_temp.tx('cc_ott');
select ok((select transaction_id is null and collection_month = 12 from cc_f where work_year = 2034 and work_month = 10), 'movimento eliminato: la previsione torna aperta, dov''era');
select results_eq('select * from cc_budget', 'select * from cc_before', 'e il budget non cambia');

-- 9. Togliere l'aggancio ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.collect('2035-03-05', pg_temp.line(pg_temp.fid(2035,1), 4760, 'cc_gen'))$$, 'incassa gennaio');
select lives_ok($$update public.revenue_forecasts set transaction_id = null where id = pg_temp.fid(2035,1)$$, 'l''aggancio si toglie');
select lives_ok($$update public.revenue_forecasts set days = 18 where id = pg_temp.fid(2035,1)$$, 'e poi si modifica');

-- 12. Inevaso --------------------------------------------------------------------------------------
select throws_ok($$update public.revenue_forecasts set lost_at = now() where id = pg_temp.fid(2034,12)$$, '23514', null, 'una incassata non può essere inevasa');
select results_eq($$select amount from cc_budget where year = 2035 and month = 3$$, $$values (5040.00::numeric)$$, 'prima: marzo ha la previsione');
select lives_ok($$update public.revenue_forecasts set lost_at = now() where id = pg_temp.fid(2035,1)$$, 'segna inevaso');
select is((select count(*)::int from cc_budget where year = 2035 and month = 3), 0, 'esce dal budget');
select throws_ok($$select pg_temp.collect('2035-03-05', pg_temp.line(pg_temp.fid(2035,1), 1))$$, '22023', 'Previsioni non valide o già incassate', 'inevasa: non si incassa');
select throws_ok($$select public.link_revenue_forecast(pg_temp.fid(2035,1), pg_temp.tx('cc_dic'))$$, '22023', 'Previsioni non valide o già incassate', 'inevasa: non si aggancia');
select throws_ok($$select public.close_month_and_move(2035, 3, jsonb_build_array(jsonb_build_object('id', pg_temp.fid(2035,1), 'year', 2035, 'month', 4)))$$, '22023', 'Previsione da spostare non valida', 'inevasa: non si sposta alla chiusura');
select lives_ok($$update public.revenue_forecasts set lost_at = null where id = pg_temp.fid(2035,1)$$, 'si riapre');
select results_eq($$select amount from cc_budget where year = 2035 and month = 3$$, $$values (5040.00::numeric)$$, 'e torna nel budget');
update public.revenue_forecasts set lost_at = now() where id = pg_temp.fid(2034,11);
select lives_ok($$update public.revenue_forecasts set lost_at = now() where id = pg_temp.fid(2034,10)$$, 'inevaso in un mese chiuso');
select results_eq($$select amount from cc_budget where year = 2034 and month = 12$$, $$values (6160.00::numeric)$$, 'il mese chiuso non cambia');

-- 13. Nome del cliente -----------------------------------------------------------------------------
select lives_ok($$select public.create_client('cc_rinomina')$$, 'cliente da rinominare');
insert into public.categories (budget_item_id, name) select id, 'cc_rinomina_extra' from public.budget_items where name = 'cc_rinomina';
select lives_ok($$update public.budget_items set name = 'cc_rinominato' where name = 'cc_rinomina'$$, 'rinomina');
select results_eq($$select c.name from public.categories c join public.budget_items b on b.id = c.budget_item_id where b.name = 'cc_rinominato' order by c.name$$, $$values ('cc_rinomina_extra'::text), ('cc_rinominato')$$, 'la categoria omonima segue, le altre no');
select throws_ok($$update public.budget_items set name = 'cc_rinomina_extra' where name = 'cc_rinominato'$$, '23505', null, 'nome di un''altra categoria: rifiutato');
select is((select count(*)::int from public.budget_items where name = 'cc_rinominato'), 1, 'e la voce non cambia');

-- 10. Archiviazione ------------------------------------------------------------------------------
select throws_ok($$update public.budget_items set archived = true where name = 'cc_cliente'$$, '23503', 'Ci sono incassi previsti ancora aperti: cc_cliente', 'cliente con previsioni aperte: non si archivia');
select throws_ok($$update public.macro_areas set archived = true where name = 'cc_pro'$$, '23503', null, 'nemmeno il suo gruppo');
delete from public.revenue_forecasts where transaction_id is null and lost_at is null and budget_item_id = (select id from public.budget_items where name = 'cc_cliente');
select ok((select count(*) > 0 from cc_f where lost_at is not null), 'restano le inevase');
select lives_ok($$update public.budget_items set archived = true where name = 'cc_cliente'$$, 'senza previsioni aperte si archivia');

-- 1b. La scheda blocca l'eliminazione della voce (restrict)
select throws_ok($$delete from public.budget_items where name = 'cc_altro_cliente'$$, '23503', null, 'voce con dati: non si elimina');

reset role;
-- 11. Permessi e RLS ------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.clients'::regclass), 'RLS attiva su clients');
select policies_are('public', 'clients', array['clients_owner'], 'una sola policy');
select ok(not has_table_privilege('anon', 'public.clients', 'select'), 'anon non legge i clienti');
select ok(not has_function_privilege('anon', f, 'execute'), 'anon non esegue ' || f) from unnest(array[
  'public.create_client(text,numeric,date)', 'public.collect_revenue(date,bigint,bigint,jsonb)',
  'public.link_revenue_forecast(bigint,bigint)', 'public.close_month_and_move(integer,integer,jsonb)', 'public.lock_open_forecasts(bigint[])']) f;
select ok(has_function_privilege('authenticated', f, 'execute'), 'authenticated esegue ' || f) from unnest(array[
  'public.create_client(text,numeric,date)', 'public.collect_revenue(date,bigint,bigint,jsonb)',
  'public.link_revenue_forecast(bigint,bigint)', 'public.close_month_and_move(integer,integer,jsonb)']) f;
select ok((select bool_and(not prosecdef) from pg_proc where proname in ('create_client','collect_revenue','link_revenue_forecast','close_month_and_move','lock_open_forecasts',
  'guard_revenue_forecast','sync_forecasts_with_transaction','remove_forecast_from_closed_month','prevent_moving_collected_category','prevent_archiving_with_open_forecasts')), 'tutte security invoker');
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select is((select count(*)::int from public.clients), 0, 'RLS: senza utente non si vede nulla');
reset role;

select * from finish();
rollback;
