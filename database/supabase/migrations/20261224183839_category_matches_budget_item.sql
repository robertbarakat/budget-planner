-- La categoria di movimenti e righe di budget deve essere della loro voce, come già per le ricorrenze.
-- La foreign key semplice su category_id diventa composta: (category_id, budget_item_id) -> categories (id, budget_item_id).
-- Con `on update cascade`, spostando una categoria la voce di movimenti, budget e ricorrenze si aggiorna da sola.
-- Senza categoria (trasferimenti, righe di budget di voce) il vincolo non si applica.
-- Se esistono righe incoerenti la migrazione fallisce e non cambia nulla.

alter table public.transactions
  drop constraint transactions_category_id_fkey,
  add constraint transactions_category_item_fkey foreign key (category_id, budget_item_id)
    references public.categories (id, budget_item_id) on update cascade on delete restrict;

alter table public.budget_entries
  drop constraint budget_entries_category_id_fkey,
  add constraint budget_entries_category_item_fkey foreign key (category_id, budget_item_id)
    references public.categories (id, budget_item_id) on update cascade on delete restrict;

-- move_category: basta spostare la categoria, il resto segue in cascata (gli update espliciti non servono più).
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

  -- Ricorrenze, righe di budget e movimenti della categoria seguono in cascata.
  update public.categories
     set budget_item_id = p_budget_item_id,
         sort_order = (select coalesce(max(c.sort_order), -1) + 1 from public.categories c where c.budget_item_id = p_budget_item_id)
   where id = p_category_id;
end;
$$;

-- Non più usata (c'è move_category) e, col vincolo, non potrebbe più mettere i movimenti su una voce diversa.
drop function public.reclassify_category_history(bigint, bigint, date, date);
