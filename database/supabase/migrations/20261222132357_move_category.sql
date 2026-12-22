-- Spostare una categoria su un'altra voce di budget, con tutto ciò che è collegato, in un'unica transazione:
-- ricorrenze (seguono da sole, vedi recurrences_category_item_fkey), righe di budget della categoria e movimenti.
-- Si sposta sempre anche lo storico (scelta del 22/12/2026): niente categoria "a due teste".
-- Le righe di budget della voce senza categoria restano dove sono.
-- security invoker: valgono le policy RLS dell'utente che la chiama.

create or replace function public.move_category(
  p_category_id    bigint,
  p_budget_item_id bigint
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_category public.categories%rowtype;
  v_source   public.budget_items%rowtype;
  v_target   public.budget_items%rowtype;
begin
  if p_category_id is null or p_budget_item_id is null then
    raise exception 'Categoria e voce di budget sono obbligatorie' using errcode = '22023';
  end if;

  select * into v_category from public.categories where id = p_category_id for update;
  if not found then
    raise exception 'Categoria inesistente: %', p_category_id using errcode = '23503';
  end if;
  select * into v_target from public.budget_items where id = p_budget_item_id for share;
  if not found then
    raise exception 'Voce di budget inesistente: %', p_budget_item_id using errcode = '23503';
  end if;
  if v_category.budget_item_id = p_budget_item_id then
    return;
  end if;
  select * into v_source from public.budget_items where id = v_category.budget_item_id for share;

  if v_target.kind <> v_source.kind then
    raise exception 'Una categoria si sposta solo tra voci dello stesso tipo (uscita o entrata)' using errcode = '22023';
  end if;
  if v_target.archived then
    raise exception 'La voce di destinazione è archiviata' using errcode = '22023';
  end if;
  -- "Paga" nel calendario F24 ha bisogno di una categoria sulla voce fiscale.
  if v_source.tax_role is not null and not exists (
    select 1 from public.categories c
     where c.budget_item_id = v_source.id and c.id <> p_category_id and not c.archived
  ) then
    raise exception 'È l''ultima categoria di una voce fiscale: non si può spostare' using errcode = '22023';
  end if;

  -- La categoria per prima: le ricorrenze la seguono in cascata.
  update public.categories
     set budget_item_id = p_budget_item_id,
         sort_order = (select coalesce(max(c.sort_order), -1) + 1 from public.categories c where c.budget_item_id = p_budget_item_id)
   where id = p_category_id;

  update public.budget_entries set budget_item_id = p_budget_item_id where category_id = p_category_id;

  update public.transactions
     set budget_item_id = p_budget_item_id
   where category_id = p_category_id;
end;
$$;

-- Non chiamabile da anon (né da PUBLIC); solo utenti autenticati.
revoke all on function public.move_category(bigint, bigint) from public, anon;
grant execute on function public.move_category(bigint, bigint) to authenticated;
