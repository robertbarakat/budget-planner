-- Riepilogo per l'analisi dei risparmi (IA): totali per mese, macro-area, voce e categoria, con previsto e reale.
-- Due funzioni: `monthly_summary` (righe) e `ai_summary` (JSON compatto per il modello).
-- Nessun dato personale: solo nomi di macro-aree, voci e categorie e importi; mai descrizioni, conti o IBAN.

-- Importi per mese. `actual` e `planned` sono nella direzione naturale della voce: per una voce di spesa un'uscita conta +
-- e un rimborso (entrata sulla stessa voce) conta -; per una voce di entrata il contrario. I trasferimenti sono esclusi.
create or replace function public.monthly_summary(p_from date, p_to date)
returns table (
  year            smallint,
  month           smallint,
  macro_area_id   bigint,
  macro_area      text,
  budget_item_id  bigint,
  budget_item     text,
  category_id     bigint,
  category        text,
  kind            text,
  is_tax          boolean,
  actual          numeric,
  planned         numeric,
  is_closed       boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'intervallo non valido: da % a %', p_from, p_to using errcode = '22023';
  end if;

  return query
  with actual as (
    select extract(year from t.transaction_date)::smallint as y,
           extract(month from t.transaction_date)::smallint as m,
           coalesce(t.budget_item_id, c.budget_item_id) as item_id,
           t.category_id as cat_id,
           sum(case when t.type::text = b.kind::text then t.amount else -t.amount end) as amount
      from public.transactions t
      left join public.categories c on c.id = t.category_id
      join public.budget_items b on b.id = coalesce(t.budget_item_id, c.budget_item_id)
     where t.type in ('income', 'expense')
       and t.transaction_date between p_from and p_to
     group by 1, 2, 3, 4
  ),
  planned as (
    select e.year as y, e.month as m, e.budget_item_id as item_id, e.category_id as cat_id, sum(e.amount) as amount
      from public.budget_entries e
     where make_date(e.year, e.month, 1) between date_trunc('month', p_from)::date and p_to
     group by 1, 2, 3, 4
  ),
  joined as (
    select coalesce(a.y, p.y) as y, coalesce(a.m, p.m) as m,
           coalesce(a.item_id, p.item_id) as item_id, coalesce(a.cat_id, p.cat_id) as cat_id,
           coalesce(a.amount, 0) as actual, coalesce(p.amount, 0) as planned
      from actual a
      full join planned p on p.y = a.y and p.m = a.m and p.item_id = a.item_id and p.cat_id is not distinct from a.cat_id
  )
  select j.y, j.m, ma.id, ma.name, bi.id, bi.name, c.id, c.name, bi.kind::text, bi.tax_role is not null,
         round(j.actual, 2), round(j.planned, 2),
         exists (select 1 from public.closed_months cm where cm.year = j.y and cm.month = j.m)
    from joined j
    join public.budget_items bi on bi.id = j.item_id
    join public.macro_areas ma on ma.id = bi.macro_area_id
    left join public.categories c on c.id = j.cat_id
   order by j.y, j.m, ma.name, bi.name, c.name;
end;
$function$;

-- Stesso riepilogo in JSON compatto: gerarchia macro-area -> voce -> categoria, con le serie mensili (`actual`, `planned`)
-- allineate all'elenco `months`. Le categorie senza importi nel periodo non compaiono.
create or replace function public.ai_summary(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'intervallo non valido: da % a %', p_from, p_to using errcode = '22023';
  end if;

  with months as (
    select to_char(d, 'YYYY-MM') as ym, extract(year from d)::smallint as y, extract(month from d)::smallint as m
      from generate_series(date_trunc('month', p_from)::date, date_trunc('month', p_to)::date, interval '1 month') as d
  ),
  s as (select * from public.monthly_summary(p_from, p_to)),
  combos as (
    select distinct macro_area_id, macro_area, budget_item_id, budget_item, kind, is_tax, category_id, category from s
  ),
  series as (
    select c.*,
           array_agg(coalesce(s.actual, 0) order by mo.ym) as actual,
           array_agg(coalesce(s.planned, 0) order by mo.ym) as planned
      from combos c
     cross join months mo
      left join s on s.budget_item_id = c.budget_item_id and s.category_id is not distinct from c.category_id
                 and s.year = mo.y and s.month = mo.m
     group by c.macro_area_id, c.macro_area, c.budget_item_id, c.budget_item, c.kind, c.is_tax, c.category_id, c.category
  ),
  items as (
    select macro_area_id, macro_area, budget_item_id, budget_item, kind, is_tax,
           jsonb_agg(jsonb_build_object('name', coalesce(category, '(senza categoria)'), 'actual', to_jsonb(actual), 'planned', to_jsonb(planned))
                     order by category nulls first) as categories
      from series
     group by macro_area_id, macro_area, budget_item_id, budget_item, kind, is_tax
  ),
  areas as (
    select macro_area, jsonb_agg(jsonb_build_object('name', budget_item, 'kind', kind, 'is_tax', is_tax, 'categories', categories)
                                 order by budget_item) as item_list
      from items
     group by macro_area_id, macro_area
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'currency', 'EUR',
    'notes', 'actual = importo reale, planned = importo previsto, per mese (stesso ordine di months). Per le voci di spesa i rimborsi sono sottratti. Le voci con is_tax = true sono imposte e contributi: non sono risparmio possibile.',
    'months', (select jsonb_agg(ym order by ym) from months),
    'closed_months', (select coalesce(jsonb_agg(mo.ym order by mo.ym), '[]'::jsonb)
                        from months mo join public.closed_months cm on cm.year = mo.y and cm.month = mo.m),
    'macro_areas', coalesce((select jsonb_agg(jsonb_build_object('name', macro_area, 'items', item_list) order by macro_area) from areas), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

revoke execute on function public.monthly_summary(date, date) from public, anon;
grant execute on function public.monthly_summary(date, date) to authenticated;
revoke execute on function public.ai_summary(date, date) from public, anon;
grant execute on function public.ai_summary(date, date) to authenticated;
