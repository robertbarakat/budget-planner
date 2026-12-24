-- L'altro verso del blocco sull'archiviazione: una ricorrenza non si crea, non si riattiva e non si prolunga
-- sotto una categoria, una voce o una macro-area archiviata (es. ricorrenza finita a cui si sposta la data di fine).

create or replace function public.prevent_recurrence_on_archived()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.archived then
    return new;
  end if;
  -- Conta solo ciò che cambia le scadenze o il collegamento: nome, importo e conto restano modificabili.
  -- La sola voce cambia quando si sposta la categoria (move_category), che ha i suoi controlli.
  if tg_op = 'UPDATE' then
    if row(new.category_id, new.start_date, new.end_date, new.frequency, new.archived)
       is not distinct from row(old.category_id, old.start_date, old.end_date, old.frequency, old.archived) then
      return new;
    end if;
  end if;
  if exists (
    select 1 from public.categories c
      join public.budget_items b on b.id = c.budget_item_id
      join public.macro_areas m on m.id = b.macro_area_id
     where c.id = new.category_id and (c.archived or b.archived or m.archived)
  ) then
    raise exception 'Ricorrenza su una categoria, voce o macro-area archiviata' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger recurrences_prevent_archived_target
  before insert or update on public.recurrences
  for each row execute function public.prevent_recurrence_on_archived();

revoke execute on function public.prevent_recurrence_on_archived() from public, anon;
