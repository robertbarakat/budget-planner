-- Una voce di budget o una macro-area con ricorrenze in corso non si archivia: la registrazione automatica
-- continuerebbe a creare movimenti sotto una voce che non si vede più. Stessa regola delle categorie.

create or replace function public.prevent_archiving_with_recurrences()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_names text;
begin
  select string_agg(r.name, ', ' order by r.name) into v_names
    from public.recurrences r
    join public.budget_items b on b.id = r.budget_item_id
   where case tg_table_name when 'macro_areas' then b.macro_area_id else b.id end = new.id
     and not r.archived
     and (r.end_date is null or r.end_date >= current_date
          or exists (select 1 from public.recurrence_occurrences o where o.recurrence_id = r.id and o.registered_at is null));
  if v_names is not null then
    raise exception 'Ci sono ricorrenze in corso: %', v_names using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger budget_items_prevent_archiving
  before update of archived on public.budget_items
  for each row
  when (new.archived and not old.archived)
  execute function public.prevent_archiving_with_recurrences();

create trigger macro_areas_prevent_archiving
  before update of archived on public.macro_areas
  for each row
  when (new.archived and not old.archived)
  execute function public.prevent_archiving_with_recurrences();

revoke execute on function public.prevent_archiving_with_recurrences() from public, anon;
