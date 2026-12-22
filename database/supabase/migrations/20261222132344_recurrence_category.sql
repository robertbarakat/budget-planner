-- La ricorrenza salva la sua categoria: il legame non si deduce più dal nome.
-- La coppia (categoria, voce) è vincolata: una categoria di un'altra voce è impossibile, e spostando la categoria
-- la voce della ricorrenza si aggiorna da sola (on update cascade).

alter table public.categories
  add constraint categories_id_budget_item_key unique (id, budget_item_id);

alter table public.recurrences add column category_id bigint;

-- Ricorrenze esistenti: la categoria che la registrazione automatica usa oggi (attiva, omonima, poi la prima).
update public.recurrences r set category_id = (
  select c.id from public.categories c
   where c.budget_item_id = r.budget_item_id
     and (r.archived or not c.archived) -- una ricorrenza in corso non prende una categoria archiviata
   order by c.archived, (lower(c.name) = lower(r.name)) desc, c.sort_order, c.id
   limit 1);

-- Ricorrenze senza una categoria possibile: la migrazione si ferma e dice quali, da sistemare a mano.
do $$
declare
  v_names text;
begin
  select string_agg(name, ', ') into v_names from public.recurrences where category_id is null;
  if v_names is not null then
    raise exception 'Ricorrenze con la voce senza categorie attive: %', v_names;
  end if;
end;
$$;

alter table public.recurrences
  alter column category_id set not null,
  add constraint recurrences_category_item_fkey foreign key (category_id, budget_item_id)
    references public.categories (id, budget_item_id) on update cascade on delete restrict;
create index recurrences_category_idx on public.recurrences (category_id);

-- Le righe di budget delle scadenze prendono la stessa categoria.
update public.budget_entries e set category_id = r.category_id
  from public.recurrence_occurrences o
  join public.recurrences r on r.id = o.recurrence_id
 where o.budget_entry_id = e.id and e.category_id is null and e.budget_item_id = r.budget_item_id;

-- Cambiando voce o categoria di una ricorrenza, le scadenze non ancora registrate seguono (le registrate restano).
create or replace function public.sync_recurrence_classification()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.budget_entries e
     set budget_item_id = new.budget_item_id, category_id = new.category_id
    from public.recurrence_occurrences o
   where o.recurrence_id = new.id and o.budget_entry_id = e.id and o.registered_at is null;
  return null;
end;
$$;

create trigger recurrences_sync_classification
  after update of budget_item_id, category_id on public.recurrences
  for each row
  when (old.budget_item_id is distinct from new.budget_item_id or old.category_id is distinct from new.category_id)
  execute function public.sync_recurrence_classification();

-- Una categoria usata da una ricorrenza in corso non si archivia.
create or replace function public.prevent_archiving_recurring_category()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.recurrences r
     where r.category_id = new.id and not r.archived
       and (r.end_date is null or r.end_date >= current_date
            or exists (select 1 from public.recurrence_occurrences o where o.recurrence_id = r.id and o.registered_at is null))
  ) then
    raise exception 'Categoria usata da una ricorrenza in corso' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger categories_prevent_archiving
  before update of archived on public.categories
  for each row
  when (new.archived and not old.archived)
  execute function public.prevent_archiving_recurring_category();

revoke execute on function public.sync_recurrence_classification() from public, anon;
revoke execute on function public.prevent_archiving_recurring_category() from public, anon;

-- Le righe di budget generate hanno la categoria della ricorrenza.
create or replace function public.apply_recurrence(
  p_recurrence_id bigint,
  p_due_dates     date[]
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_recurrence public.recurrences%rowtype;
  v_date       date;
  v_entry_id   bigint;
  v_created    integer := 0;
begin
  if p_due_dates is null then
    raise exception 'p_due_dates non può essere null' using errcode = '22023';
  end if;

  select * into v_recurrence from public.recurrences where id = p_recurrence_id;
  if not found then
    raise exception 'Ricorrenza % non trovata', p_recurrence_id using errcode = 'P0002';
  end if;
  if v_recurrence.archived then
    raise exception 'La ricorrenza % è archiviata', p_recurrence_id using errcode = '22023';
  end if;

  if exists (
    select 1 from unnest(p_due_dates) as d(due_date)
    where d.due_date is null
       or d.due_date < v_recurrence.start_date
       or (v_recurrence.end_date is not null and d.due_date > v_recurrence.end_date)
  ) then
    raise exception 'Una data è nulla o fuori dal periodo della ricorrenza' using errcode = '22023';
  end if;

  for v_date in
    select distinct d.due_date
    from unnest(p_due_dates) as d(due_date)
    where not exists (
      select 1 from public.recurrence_occurrences o
      where o.recurrence_id = p_recurrence_id and o.due_date = d.due_date
    )
    order by d.due_date
  loop
    insert into public.budget_entries (budget_item_id, category_id, year, month, amount, source)
    values (
      v_recurrence.budget_item_id,
      v_recurrence.category_id,
      extract(year from v_date)::smallint,
      extract(month from v_date)::smallint,
      v_recurrence.base_amount,
      'recurrence'
    )
    returning id into v_entry_id;

    insert into public.recurrence_occurrences (recurrence_id, due_date, amount, budget_entry_id)
    values (p_recurrence_id, v_date, v_recurrence.base_amount, v_entry_id);

    v_created := v_created + 1;
  end loop;

  return v_created;
end;
$$;

-- Il movimento usa la categoria salvata, non più il nome.
create or replace function public.register_due_recurrence_transactions(p_today date)
returns integer
language plpgsql
set search_path = ''
as $function$
declare
  v_row         record;
  v_transaction bigint;
  v_count       integer := 0;
begin
  if p_today is null then
    raise exception 'p_today non può essere null' using errcode = '22023';
  end if;

  for v_row in
    select o.id as occurrence_id, o.amount, o.due_date, r.name, r.account_id, r.budget_item_id, r.category_id, b.kind
      from public.recurrence_occurrences o
      join public.recurrences r on r.id = o.recurrence_id
      join public.budget_items b on b.id = r.budget_item_id
     where o.registered_at is null
       and o.due_date <= p_today
       and not r.archived
     order by o.due_date, o.id
       for update of o skip locked
  loop
    insert into public.transactions (type, amount, transaction_date, account_id, category_id, budget_item_id, comment)
    values ((case v_row.kind when 'income' then 'income' else 'expense' end)::public.transaction_type,
            v_row.amount, v_row.due_date, v_row.account_id, v_row.category_id, v_row.budget_item_id, v_row.name)
    returning id into v_transaction;
    update public.recurrence_occurrences
       set transaction_id = v_transaction, registered_at = now()
     where id = v_row.occurrence_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
