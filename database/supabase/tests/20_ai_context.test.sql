-- Contesto per il consulente IA (`ai_context`): cifre ricalcolate a mano su dati di prova.
-- Esegui con `npx supabase test db`, da database/. Tutto gira in una transazione annullata a fine file.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- Senza mesi chiusi non c'è nulla da analizzare
select is(public.ai_context('2026-04-15')->>'last_closed_month', null, 'nessun mese chiuso: last_closed_month nullo');

-- Fixture: due aree (una professionale), tre voci, un conto con saldo iniziale 2026 = 1000
insert into public.macro_areas (name, is_professional) values ('t_casa', false), ('t_lavoro', true);
insert into public.budget_items (macro_area_id, name, kind) select id, 't_mutuo', 'expense' from public.macro_areas where name = 't_casa';
insert into public.budget_items (macro_area_id, name, kind) select id, 't_cibo', 'expense' from public.macro_areas where name = 't_casa';
insert into public.budget_items (macro_area_id, name, kind) select id, 't_ricavi', 'income' from public.macro_areas where name = 't_lavoro';
insert into public.categories (budget_item_id, name) select id, 'c_' || substr(name, 3) from public.budget_items where name in ('t_mutuo', 't_cibo', 't_ricavi');
insert into public.budget_items (macro_area_id, name, kind) select id, 't_extra', 'expense' from public.macro_areas where name = 't_casa';
insert into public.categories (budget_item_id, name) select id, 'c_pizza' from public.budget_items where name = 't_extra';
insert into public.categories (budget_item_id, name) select id, 'c_super' from public.budget_items where name = 't_extra';
insert into public.accounts (name) values ('t_conto');
insert into public.opening_balances (account_id, year, amount) select id, 2026, 1000 from public.accounts where name = 't_conto';

create function pg_temp.tx(p_type text, p_date date, p_amount numeric, p_cat text, p_comment text default null) returns void language sql as $$
  insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
  select p_type::public.transaction_type, p_date, p_amount, a.id, c.id, c.budget_item_id, p_comment
    from public.accounts a, public.categories c where a.name = 't_conto' and c.name = p_cat
$$;

-- 2026: mutuo 300 x 3; cibo 100 + 150 + 50 - rimborso 20 = 280; ricavi 2000 + 1000; aprile (aperto) cibo 40 già registrato
select pg_temp.tx('expense', '2026-01-10', 300, 'c_mutuo', 'Rata mutuo');
select pg_temp.tx('expense', '2026-02-10', 300, 'c_mutuo', 'Rata mutuo');
select pg_temp.tx('expense', '2026-03-10', 300, 'c_mutuo', 'Rata mutuo');
select pg_temp.tx('expense', '2026-01-20', 100, 'c_cibo');
select pg_temp.tx('expense', '2026-02-20', 150, 'c_cibo', 'Cena fuori');
select pg_temp.tx('expense', '2026-03-05', 50, 'c_cibo');
select pg_temp.tx('income', '2026-03-20', 20, 'c_cibo', 'Rimborso');
select pg_temp.tx('income', '2026-02-25', 2000, 'c_ricavi', 'Fattura GDS');
select pg_temp.tx('income', '2026-03-25', 1000, 'c_ricavi');
select pg_temp.tx('expense', '2026-04-03', 40, 'c_cibo');
-- 2025: cibo 80 + 90 + 60 (gen-mar) + 70 (aprile) + 200 (dicembre); mutuo 300 (marzo); ricavi 500 (marzo) + 700 (dicembre)
select pg_temp.tx('expense', '2025-01-15', 80, 'c_cibo');
select pg_temp.tx('expense', '2025-02-15', 90, 'c_cibo');
select pg_temp.tx('expense', '2025-03-15', 60, 'c_cibo');
select pg_temp.tx('expense', '2025-04-15', 70, 'c_cibo');
select pg_temp.tx('expense', '2025-12-15', 200, 'c_cibo');
select pg_temp.tx('expense', '2025-03-10', 300, 'c_mutuo');
select pg_temp.tx('income', '2025-03-25', 500, 'c_ricavi');
select pg_temp.tx('income', '2025-12-20', 700, 'c_ricavi');

-- Voce con due categorie: 2026 pizza 60 (feb), super 140 (mar) + 10 (aprile, aperto); 2025 pizza 20 (mar), super 100 (gen) + 50 (aprile, fuori periodo)
select pg_temp.tx('expense', '2026-02-12', 60, 'c_pizza');
select pg_temp.tx('expense', '2026-03-12', 140, 'c_super');
select pg_temp.tx('expense', '2026-04-12', 10, 'c_super');
select pg_temp.tx('expense', '2025-03-12', 20, 'c_pizza');
select pg_temp.tx('expense', '2025-01-12', 100, 'c_super');
select pg_temp.tx('expense', '2025-04-12', 50, 'c_super');

-- Previsto 2026: cibo gen 120 (mese chiuso), apr 120, mag 120; mutuo apr 300, mag 300; ricavi apr 1500, mag 1500
insert into public.budget_entries (budget_item_id, year, month, amount)
select b.id, v.y, v.m, v.a from public.budget_items b
  join (values ('t_cibo', 2026, 1, 120), ('t_cibo', 2026, 4, 120), ('t_cibo', 2026, 5, 120),
               ('t_mutuo', 2026, 4, 300), ('t_mutuo', 2026, 5, 300),
               ('t_ricavi', 2026, 4, 1500), ('t_ricavi', 2026, 5, 1500)) as v(n, y, m, a) on v.n = b.name;

insert into public.closed_months (year, month) values (2026, 1), (2026, 2), (2026, 3);

-- Ricorrenze: mutuo a termine (scadenze 10/4 già passata, 10/5 e 10/6 residue), abbonamento senza fine, una archiviata
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date, end_date)
  select 't_rec_mutuo', b.id, (select min(c.id) from public.categories c where c.budget_item_id = b.id), a.id, 300, 'monthly', date '2026-01-10', date '2026-06-10' from public.budget_items b, public.accounts a where b.name = 't_mutuo' and a.name = 't_conto';
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date)
  select 't_rec_abbonamento', b.id, (select min(c.id) from public.categories c where c.budget_item_id = b.id), a.id, 10, 'monthly', date '2026-01-01' from public.budget_items b, public.accounts a where b.name = 't_cibo' and a.name = 't_conto';
insert into public.recurrences (name, budget_item_id, category_id, account_id, base_amount, frequency, start_date, archived)
  select 't_rec_archiviata', b.id, (select min(c.id) from public.categories c where c.budget_item_id = b.id), a.id, 5, 'monthly', date '2026-01-01', true from public.budget_items b, public.accounts a where b.name = 't_cibo' and a.name = 't_conto';
insert into public.recurrence_occurrences (recurrence_id, due_date, amount)
  select r.id, d.due, 300 from public.recurrences r, (values (date '2026-04-10'), (date '2026-05-10'), (date '2026-06-10')) as d(due) where r.name = 't_rec_mutuo';
insert into public.recurrence_occurrences (recurrence_id, due_date, amount)
  select r.id, date '2026-05-01', 10 from public.recurrences r where r.name = 't_rec_abbonamento';

-- Fisco: parametri 2026, una scadenza F24 e una rateizzazione con 2 rate residue (100 + 100) e 1 passata
insert into public.tax_parameters (year, profitability_coefficient, inps_rate, substitute_tax_rate, activity_start_year) values (2026, 67, 26.07, 15, 2025);
insert into public.f24_deadlines (reference_year, tax_type, due_date, amount) values (2026, 'substitute_tax_advance', '2026-06-30', 500);
-- Una scadenza già pagata (collegata a un movimento reale) e una pagata più piccola: diventano solo un totale
insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, transaction_id)
  select 2026, 'inps_balance', '2026-03-16', 150, id from public.transactions where transaction_date = '2026-03-10' and amount = 300 order by id limit 1;
insert into public.installment_plans (description, total_amount, tax_type, reference_year) values ('t_piano', 300, 'inps_balance', 2025);
insert into public.installments (plan_id, number, due_date, amount, tax_type, reference_year, principal)
  select p.id, v.n, v.d, 100, 'inps_balance', 2025, 100 from public.installment_plans p,
    (values (1, date '2026-03-16'), (2, date '2026-05-16'), (3, date '2026-06-16')) as v(n, d) where p.description = 't_piano';

create temp table ctx as select public.ai_context('2026-04-15') as j;
create temp table ctx_items as
  select it as j, it->>'name' as name from ctx, jsonb_array_elements(ctx.j->'macro_areas') ma, jsonb_array_elements(ma->'items') it;

-- Struttura generale
select is((select j->>'last_closed_month' from ctx), '2026-03', 'ultimo mese chiuso: marzo 2026');
select is((select j->'period_actual'->>'months' from ctx), '3', 'periodo reale: 3 mesi');
select is((select j->'open_months' from ctx), '[4,5,6,7,8,9,10,11,12]'::jsonb, 'mesi aperti: da aprile a dicembre');
select is((select j->'prior_years' from ctx), '[2025]'::jsonb, 'anni precedenti con movimenti: solo 2025');
select is((select j->'unclosed_gaps' from ctx), '[]'::jsonb, 'nessun buco tra i mesi chiusi');
select ok((select length(j::text) < 45000 from ctx), 'il JSON sta sotto 45.000 caratteri');
select is((select j->>'detail_level' from ctx), '0', 'con pochi dati il dettaglio è completo');

-- Cibo: reale 100+150+50-20 = 280; previsto gen-mar 120; parziale aprile 40; aperto 240; proiezione 280+240 = 520
select is((select (j->>'actual_ytd')::numeric from ctx_items where name = 't_cibo'), 280.00::numeric, 'cibo: reale gen-mar 280 (rimborso sottratto)');
select is((select (j->>'planned_ytd')::numeric from ctx_items where name = 't_cibo'), 120.00::numeric, 'cibo: previsto dei mesi chiusi 120');
select is((select (j->>'partial_actual_open')::numeric from ctx_items where name = 't_cibo'), 40.00::numeric, 'cibo: reale parziale di aprile 40, separato');
select is((select (j->>'planned_open')::numeric from ctx_items where name = 't_cibo'), 240.00::numeric, 'cibo: previsto mesi aperti 240');
select is((select (j->>'projection_year_end')::numeric from ctx_items where name = 't_cibo'), 520.00::numeric, 'cibo: proiezione 280 + 240 = 520 (senza il reale parziale)');
-- Stesso periodo 2025: 80+90+60 = 230 (aprile e dicembre esclusi); anno intero 500
select is((select (j->'prior'->0->>'same_period')::numeric from ctx_items where name = 't_cibo'), 230.00::numeric, 'cibo 2025: stesso periodo gen-mar 230');
select is((select (j->'prior'->0->>'full_year')::numeric from ctx_items where name = 't_cibo'), 500.00::numeric, 'cibo 2025: anno intero 500');
select is((select j->'top_notes'->0->>'text' from ctx_items where name = 't_cibo'), 'cena fuori', 'cibo: nota più pesante "cena fuori"');
-- Mutuo: 900, aperto 600, proiezione 1500; 2025 stesso periodo 300
select is((select (j->>'actual_ytd')::numeric from ctx_items where name = 't_mutuo'), 900.00::numeric, 'mutuo: reale 900');
select is((select (j->>'projection_year_end')::numeric from ctx_items where name = 't_mutuo'), 1500.00::numeric, 'mutuo: proiezione 900 + 600');
select is((select (j->'prior'->0->>'same_period')::numeric from ctx_items where name = 't_mutuo'), 300.00::numeric, 'mutuo 2025: stesso periodo 300');
select is((select j->'top_notes'->0->>'count' from ctx_items where name = 't_mutuo'), '3', 'mutuo: la nota "rata mutuo" compare 3 volte');
-- Ricavi: 3000, aperto 3000, proiezione 6000; 2025 stesso periodo 500, anno 1200
select is((select (j->>'actual_ytd')::numeric from ctx_items where name = 't_ricavi'), 3000.00::numeric, 'ricavi: reale 3000');
select is((select (j->>'projection_year_end')::numeric from ctx_items where name = 't_ricavi'), 6000.00::numeric, 'ricavi: proiezione 3000 + 3000');
select is((select (j->'prior'->0->>'full_year')::numeric from ctx_items where name = 't_ricavi'), 1200.00::numeric, 'ricavi 2025: anno intero 1200');
-- Totali di area: casa, spese = 280 + 900 = 1180; 2025 stesso periodo 230 + 300 = 530
select is((select (ma->'totals'->'expense'->>'actual_ytd')::numeric from ctx, jsonb_array_elements(ctx.j->'macro_areas') ma where ma->>'name' = 't_casa'), 1380.00::numeric, 'area casa: spese reali 1180 + 200 della voce con categorie');
select is((select (ma->'totals'->'expense'->'prior'->0->>'same_period')::numeric from ctx, jsonb_array_elements(ctx.j->'macro_areas') ma where ma->>'name' = 't_casa'), 650.00::numeric, 'area casa 2025: stesso periodo 530 + 120');
select is((select (ma->>'is_professional')::boolean from ctx, jsonb_array_elements(ctx.j->'macro_areas') ma where ma->>'name' = 't_lavoro'), true, 'area lavoro marcata professionale');

-- Campi a zero, nulli o vuoti non si mandano
select ok((select not (j ? 'is_tax') from ctx_items where name = 't_cibo'), 'is_tax falso non si manda');
select ok((select not (j ? 'planned_ytd') from ctx_items where name = 't_mutuo'), 'mutuo: previsto dei mesi chiusi a zero, non si manda');
select ok((select not (j ? 'partial_actual_open') from ctx_items where name = 't_mutuo'), 'mutuo: reale parziale a zero, non si manda');
select ok((select j ? 'partial_actual_open' from ctx_items where name = 't_cibo'), 'cibo: reale parziale 40 presente');
select ok((select not (ma ? 'is_professional') from ctx, jsonb_array_elements(ctx.j->'macro_areas') ma where ma->>'name' = 't_casa'), 'area non professionale: campo non mandato');
select ok((select not exists (select 1 from ctx, jsonb_array_elements(ctx.j->'large_transactions'->'expenses') e where e ? 'comment' and e->>'comment' is null)), 'nessun commento nullo');
select is((select ctx.j::text ~ ': null' from ctx), false, 'nessun valore null nel JSON');

-- Dettaglio per categoria (solo voci con almeno due categorie con importi)
select is((select jsonb_array_length(j->'categories') from ctx_items where name = 't_extra'), 2, 't_extra: due categorie');
select is((select j->'categories'->0->>'name' from ctx_items where name = 't_extra'), 'c_super', 'ordinate per reale: prima super');
select is((select (j->'categories'->0->>'actual_ytd')::numeric from ctx_items where name = 't_extra'), 140.00::numeric, 'super: reale gen-mar 140');
select is((select (j->'categories'->0->>'partial_actual_open')::numeric from ctx_items where name = 't_extra'), 10.00::numeric, 'super: reale parziale di aprile 10');
select is((select (j->'categories'->0->'prior'->0->>'same_period')::numeric from ctx_items where name = 't_extra'), 100.00::numeric, 'super 2025: stesso periodo 100 (aprile escluso)');
select is((select (j->'categories'->1->>'actual_ytd')::numeric from ctx_items where name = 't_extra'), 60.00::numeric, 'pizza: reale 60');
select ok((select not (j->'categories'->1 ? 'partial_actual_open') from ctx_items where name = 't_extra'), 'pizza: reale parziale a zero non mandato');
select is((select (j->'categories'->1->'prior'->0->>'same_period')::numeric from ctx_items where name = 't_extra'), 20.00::numeric, 'pizza 2025: stesso periodo 20');
select ok((select not (j ? 'planned_open') from ctx_items where name = 't_extra'), 't_extra: nessun previsto inventato');
select ok((select not (j ? 'categories') from ctx_items where name = 't_cibo'), 'voce con una sola categoria: nessun dettaglio duplicato');
select ok((select not (j ? 'categories') from ctx_items where name = 't_mutuo'), 'mutuo: una categoria, nessun dettaglio');
select is((select j->>'category_planned' from ctx), 'non disponibile: il previsto esiste solo per voce, non per categoria', 'il previsto per categoria è dichiarato assente');

-- Entrate attese: aprile e maggio 1500 ciascuno, in attesa
select is((select jsonb_array_length(j->'expected_income') from ctx), 2, 'entrate attese: due mesi aperti');
select is((select (j->'expected_income'->0->>'amount')::numeric from ctx), 1500.00::numeric, 'entrata attesa di aprile 1500');
select is((select j->'expected_income'->0->>'status' from ctx), 'in_attesa', 'le entrate dei mesi aperti sono "in_attesa"');

-- Ricorrenze: mutuo a termine con 2 scadenze residue (300 + 300 = 600); abbonamento senza fine; archiviata assente
select is((select jsonb_array_length(j->'recurrences') from ctx), 2, 'ricorrenze: archiviata esclusa');
select is((select (r->>'remaining_count')::int from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), 2, 'mutuo: 2 scadenze residue (quella di aprile è già passata)');
select is((select (r->>'remaining_amount')::numeric from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), 600.00::numeric, 'mutuo: residuo 600');
select is((select r->>'next_due' from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), '2026-05-10', 'mutuo: prossima scadenza 10/5');
select is((select r->>'last_due' from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), '2026-06-10', 'mutuo: ultima scadenza 10/6');
select is((select (r->>'open_ended')::boolean from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_abbonamento'), true, 'abbonamento: senza fine');
select is((select r->>'open_ended' from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), null, 'mutuo: con fine, il campo open_ended non si manda');
select is((select r->>'end_date' from ctx, jsonb_array_elements(ctx.j->'recurrences') r where r->>'name' = 't_rec_mutuo'), '2026-06-10', 'mutuo: data di fine presente');

-- Movimenti grandi: la spesa più alta è 300, con la descrizione; il rimborso non è una spesa
select is((select (j->'large_transactions'->'expenses'->0->>'amount')::numeric from ctx), 300.00::numeric, 'spesa più grande: 300');
select is((select j->'large_transactions'->'expenses'->0->>'comment' from ctx), 'Rata mutuo', 'la descrizione del movimento è inclusa');
select is((select (j->'large_transactions'->'income'->0->>'amount')::numeric from ctx), 2000.00::numeric, 'entrata più grande: 2000 (il rimborso da 20 è entrata ma più piccolo)');
select is((select j->'large_transactions'->'prior_year_expenses'->0->>'amount' from ctx), '300.00', 'movimento grande dell''anno prima, stesso periodo: 300');
select is((select (e->>'amount')::numeric from ctx, jsonb_array_elements(ctx.j->'large_transactions'->'prior_year_expenses') e where e->>'date' = '2025-12-15'), null, 'del 2025 fuori periodo (dicembre) non compare');

-- Fisco
select is((select (j->'fiscal'->'professional_income'->>'actual_ytd')::numeric from ctx), 3000.00::numeric, 'incassi professionali: 3000');
select is((select (j->'fiscal'->'professional_income'->>'projection_year_end')::numeric from ctx), 6000.00::numeric, 'incassi professionali: proiezione 6000');
select is((select (j->'fiscal'->'professional_income'->'prior'->0->>'same_period')::numeric from ctx), 500.00::numeric, 'incassi professionali 2025: stesso periodo 500');
select is((select (j->'fiscal'->'parameters'->>'profitability_coefficient')::numeric from ctx), 67::numeric, 'parametri fiscali del 2026 presenti');
select is((select jsonb_array_length(j->'fiscal'->'f24_unpaid') from ctx), 1, 'una sola scadenza F24 da pagare');
select is((select (j->'fiscal'->'f24_unpaid'->0->>'amount')::numeric from ctx), 500.00::numeric, 'la scadenza da pagare è da 500');
select is((select j->'fiscal'->'f24_paid' from ctx), '{"count": 1, "amount": 150.00}'::jsonb, 'le scadenze pagate sono solo un totale: 1 per 150');
select ok((select not (j->'fiscal' ? 'f24_deadlines') from ctx), 'la vecchia lista completa non c''è più');
select is((select (p->>'remaining_count')::int from ctx, jsonb_array_elements(ctx.j->'fiscal'->'installment_plans') p), 2, 'rateizzazione: 2 rate residue');
select is((select (p->>'remaining_amount')::numeric from ctx, jsonb_array_elements(ctx.j->'fiscal'->'installment_plans') p), 200.00::numeric, 'rateizzazione: residuo 200');

-- Cassa: 1000 + (3000 - 900 - 280) = 2820; previsto aperto: 3000 - 600 - 240 = 2160; fine anno 4980
select is((select (j->'cash'->>'end_last_closed_month')::numeric from ctx), 2620.00::numeric, 'cassa a fine marzo 2820 - 200');
select is((select (j->'cash'->>'planned_net_open_months')::numeric from ctx), 2160.00::numeric, 'flusso previsto dei mesi aperti 2160');
select is((select (j->'cash'->>'projection_year_end')::numeric from ctx), 4780.00::numeric, 'cassa prevista a fine anno 4980 - 200');

-- Un buco: marzo riaperto, chiuso maggio -> ultimo chiuso maggio, aprile e marzo nei buchi
delete from public.closed_months where year = 2026 and month = 3;
insert into public.closed_months (year, month) values (2026, 5);
select is((public.ai_context('2026-06-15')->'unclosed_gaps'), '[3,4]'::jsonb, 'buchi tra i mesi chiusi segnalati');
select is((public.ai_context('2026-06-15')->>'last_closed_month'), '2026-05', 'ultimo chiuso: maggio');

-- Riduzione del dettaglio sopra 30.000 caratteri
insert into public.macro_areas (name) select 't_mass_' || i from generate_series(1, 120) i;
insert into public.budget_items (macro_area_id, name, kind) select ma.id, 't_mass_item_' || ma.name || '_' || j, 'expense' from public.macro_areas ma, generate_series(1, 8) j where ma.name like 't_mass_%';
insert into public.categories (budget_item_id, name) select id, 'c_' || name from public.budget_items where name like 't_mass_item_%';
insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
  select 'expense', '2026-02-01', 10, a.id, c.id, c.budget_item_id, 'nota molto lunga numero ' || c.id from public.accounts a, public.categories c where a.name = 't_conto' and c.name like 'c_t_mass_item_%';
select ok((select (public.ai_context('2026-06-15')->>'detail_level')::int >= 1), 'con tantissime voci il dettaglio si riduce');
select ok((select length(public.ai_context('2026-06-15')::text) > 0), 'la funzione risponde comunque');
select ok((select length((select public.ai_context('2026-06-15'))::text) <= 45000 or (public.ai_context('2026-06-15')->>'detail_level')::int = 2), 'sotto 45.000 caratteri, oppure al massimo livello di riduzione');

-- Permessi e sola lettura
select ok(not has_function_privilege('anon', 'public.ai_context(date)', 'execute'), 'anon non può eseguire ai_context');
select ok(has_function_privilege('authenticated', 'public.ai_context(date)', 'execute'), 'authenticated può eseguire ai_context');
select is((select provolatile::text from pg_proc where oid = 'public.ai_context(date)'::regprocedure), 's', 'la funzione è STABLE');
select is((select prosecdef from pg_proc where oid = 'public.ai_context(date)'::regprocedure), false, 'la funzione è SECURITY INVOKER');

select * from finish();
rollback;
