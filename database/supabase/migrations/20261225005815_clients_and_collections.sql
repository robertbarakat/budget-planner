-- Anagrafica clienti e incassi.
-- Il cliente resta la voce di budget (entrata, macro-area professionale): `clients` è la sua scheda, senza nome proprio.
-- Una previsione di incasso è "incassata" se è agganciata a un movimento (`transaction_id`), altrimenti è "aperta".
-- Chiudere un mese non cancella più le previsioni.
-- L'incasso non tocca la previsione né la riga di budget: il mese previsto lo cambia solo l'utente.

create table public.clients (
  budget_item_id    bigint        primary key references public.budget_items (id) on delete restrict,
  legal_name        text,
  vat_number        text,
  tax_code          text,
  email             text,
  phone             text,
  address           text,
  notes             text,
  usual_daily_rate  numeric(10,2) check (usual_daily_rate >= 0),
  active_until      date,
  created_at        timestamptz   not null default now()
);

alter table public.clients enable row level security;
revoke all on public.clients from anon;
create policy clients_owner on public.clients
  for all to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);

-- Scheda vuota per i clienti che esistono già.
insert into public.clients (budget_item_id)
select b.id from public.budget_items b join public.macro_areas m on m.id = b.macro_area_id
where m.is_professional and b.kind = 'income';

alter table public.revenue_forecasts
  add column transaction_id bigint references public.transactions (id) on delete set null;
-- Un movimento copre una sola previsione: due previsioni pagate insieme sono due movimenti.
create unique index revenue_forecasts_transaction_key on public.revenue_forecasts (transaction_id) where transaction_id is not null;

-- "Inevaso": soldi considerati persi. La previsione resta in scheda ma non genera budget e non conta come aperta;
-- si può riaprire. Non convive con l'aggancio a un movimento.
alter table public.revenue_forecasts
  add column lost_at timestamptz,
  add constraint revenue_forecasts_lost_not_collected check (lost_at is null or transaction_id is null);

-- Stessa funzione di prima: in più esclude le previsioni inevase dalla somma. I mesi chiusi restano intatti.
create or replace function public.sync_revenue_forecast_entry(p_item bigint, p_year integer, p_month integer)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (select 1 from public.closed_months c where c.year = p_year and c.month = p_month) then
    return;
  end if;
  delete from public.budget_entries b
  where b.source = 'revenue_driver' and b.budget_item_id = p_item and b.year = p_year and b.month = p_month;
  insert into public.budget_entries (budget_item_id, year, month, amount, source)
  select p_item, p_year, p_month, round(sum(f.days * f.daily_rate), 2), 'revenue_driver'
  from public.revenue_forecasts f
  where f.budget_item_id = p_item and f.collection_year = p_year and f.collection_month = p_month
    and f.lost_at is null
  having sum(f.days * f.daily_rate) > 0;
end;
$$;

drop trigger closed_months_delete_collected_forecasts on public.closed_months;
drop function public.delete_collected_revenue_forecasts();

-- Regole di coerenza, valide da qualunque strada si scriva:
-- una previsione incassata non si modifica né si elimina (si può solo togliere l'aggancio);
-- l'aggancio è sempre a un'entrata della stessa voce, in qualunque mese sia arrivata;
-- una previsione aperta non si sposta in un mese chiuso.
create function public.guard_revenue_forecast()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tx public.transactions%rowtype;
begin
  if tg_op = 'DELETE' then
    if old.transaction_id is not null then
      raise exception 'La previsione è già incassata: togli prima l''aggancio' using errcode = '22023';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.transaction_id is not null then
      if row(new.budget_item_id, new.work_year, new.work_month, new.collection_year, new.collection_month, new.days, new.daily_rate)
           is distinct from row(old.budget_item_id, old.work_year, old.work_month, old.collection_year, old.collection_month, old.days, old.daily_rate)
         or (new.transaction_id is not null and new.transaction_id <> old.transaction_id)
      then
        raise exception 'La previsione è già incassata: togli prima l''aggancio' using errcode = '22023';
      end if;
    elsif new.transaction_id is null
      and row(new.collection_year, new.collection_month) is distinct from row(old.collection_year, old.collection_month)
      and exists (select 1 from public.closed_months c where c.year = new.collection_year and c.month = new.collection_month)
    then
      raise exception 'Il mese scelto è chiuso' using errcode = '22023';
    end if;
  end if;

  if new.transaction_id is not null then
    select * into v_tx from public.transactions where id = new.transaction_id;
    if not found or v_tx.type <> 'income' or v_tx.budget_item_id is distinct from new.budget_item_id then
      raise exception 'Il movimento non è un''entrata di questo cliente' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create trigger revenue_forecasts_guard
  before insert or update or delete on public.revenue_forecasts
  for each row execute function public.guard_revenue_forecast();

-- Modificare il mese di una previsione aperta che stava in un mese già chiuso toglie il suo importo
-- dalla riga di quel mese: una previsione sta in un mese solo. Le righe dei mesi chiusi senza spostamenti non si toccano.
create function public.remove_forecast_from_closed_month()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_amount numeric := round(old.days * old.daily_rate, 2);
begin
  if exists (select 1 from public.closed_months c where c.year = old.collection_year and c.month = old.collection_month) then
    delete from public.budget_entries b
     where b.source = 'revenue_driver' and b.budget_item_id = old.budget_item_id
       and b.year = old.collection_year and b.month = old.collection_month and b.amount <= v_amount;
    if not found then
      update public.budget_entries b set amount = b.amount - v_amount
       where b.source = 'revenue_driver' and b.budget_item_id = old.budget_item_id
         and b.year = old.collection_year and b.month = old.collection_month;
    end if;
  end if;
  return null;
end;
$$;

create trigger revenue_forecasts_leave_closed_month
  after update of collection_year, collection_month on public.revenue_forecasts
  for each row
  when (old.transaction_id is null and old.lost_at is null
        and (old.collection_year, old.collection_month) is distinct from (new.collection_year, new.collection_month))
  execute function public.remove_forecast_from_closed_month();

-- Il movimento agganciato non è più un'entrata di quella voce: l'aggancio si toglie e la previsione torna aperta,
-- nel mese in cui era. (Movimento eliminato: ci pensa `on delete set null`.) Data e importo non la toccano.
create function public.sync_forecasts_with_transaction()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.revenue_forecasts
     set transaction_id = null
   where transaction_id = new.id
     and (new.type <> 'income' or new.budget_item_id is distinct from budget_item_id);
  return null;
end;
$$;

create trigger transactions_sync_forecasts
  after update of type, budget_item_id on public.transactions
  for each row execute function public.sync_forecasts_with_transaction();

-- `move_category` porterebbe i movimenti su un'altra voce (in cascata, senza passare dal trigger qui sopra in modo
-- visibile all'utente) e le previsioni tornerebbero aperte: meglio bloccare e spiegare.
create function public.prevent_moving_collected_category()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.revenue_forecasts f
      join public.transactions t on t.id = f.transaction_id
     where t.category_id = old.id
  ) then
    raise exception 'La categoria ha incassi agganciati a previsioni: togli prima l''aggancio nella scheda del cliente'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger categories_prevent_moving_collected
  before update of budget_item_id on public.categories
  for each row
  when (new.budget_item_id is distinct from old.budget_item_id)
  execute function public.prevent_moving_collected_category();

-- Un cliente (o il suo gruppo) con incassi previsti ancora aperti non si archivia.
create function public.prevent_archiving_with_open_forecasts()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_names text;
begin
  select string_agg(distinct b.name, ', ') into v_names
    from public.revenue_forecasts f
    join public.budget_items b on b.id = f.budget_item_id
   where f.transaction_id is null and f.lost_at is null
     and case tg_table_name when 'macro_areas' then b.macro_area_id else b.id end = new.id;
  if v_names is not null then
    raise exception 'Ci sono incassi previsti ancora aperti: %', v_names using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger budget_items_prevent_archiving_forecasts
  before update of archived on public.budget_items
  for each row
  when (new.archived and not old.archived)
  execute function public.prevent_archiving_with_open_forecasts();

create trigger macro_areas_prevent_archiving_forecasts
  before update of archived on public.macro_areas
  for each row
  when (new.archived and not old.archived)
  execute function public.prevent_archiving_with_open_forecasts();

-- Nuovo cliente: voce di budget, categoria con lo stesso nome e scheda, tutto o niente.
-- Il nome di un cliente cambia ovunque: rinominando la voce (da Clienti o da "Voci e categorie") si rinomina,
-- nella stessa transazione, la sua categoria con lo stesso nome. Se il nuovo nome è già di un'altra categoria
-- attiva, fallisce tutto.
create function public.rename_client_category()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kind = 'income' and exists (select 1 from public.macro_areas m where m.id = new.macro_area_id and m.is_professional) then
    update public.categories set name = new.name where budget_item_id = new.id and name = old.name;
  end if;
  return new;
end;
$$;

create trigger budget_items_rename_client_category
  after update of name on public.budget_items
  for each row when (old.name is distinct from new.name)
  execute function public.rename_client_category();

revoke all on function public.rename_client_category() from public, anon;

create function public.create_client(p_name text, p_usual_daily_rate numeric default null, p_active_until date default null)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_area bigint;
  v_item bigint;
begin
  if v_name = '' then
    raise exception 'Il nome del cliente è obbligatorio' using errcode = '22023';
  end if;
  select id into v_area from public.macro_areas where is_professional and not archived order by sort_order, id limit 1;
  if v_area is null then
    raise exception 'Manca il gruppo dei ricavi professionali: crealo in Voci e categorie' using errcode = '22023';
  end if;
  begin
    insert into public.budget_items (macro_area_id, name, kind, sort_order)
    values (v_area, v_name, 'income',
            (select coalesce(max(sort_order), -1) + 1 from public.budget_items where macro_area_id = v_area))
    returning id into v_item;
    insert into public.categories (budget_item_id, name) values (v_item, v_name);
  exception when unique_violation then
    raise exception 'Esiste già una voce o una categoria con il nome «%»', v_name using errcode = '22023';
  end;
  insert into public.clients (budget_item_id, usual_daily_rate, active_until)
  values (v_item, p_usual_daily_rate, p_active_until);
  return v_item;
end;
$$;

-- Controlli comuni a incasso e aggancio: blocca le previsioni e restituisce la voce del cliente.
create function public.lock_open_forecasts(p_ids bigint[])
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item bigint;
  v_open int;
  v_items int;
begin
  perform 1 from public.revenue_forecasts where id = any(p_ids) order by id for update;
  select min(budget_item_id), count(*), count(distinct budget_item_id) into v_item, v_open, v_items
    from public.revenue_forecasts where id = any(p_ids) and transaction_id is null and lost_at is null;
  -- Lista vuota, doppioni, id inesistenti, previsioni già incassate o inevase fanno saltare il conto.
  if v_open = 0 or v_open is distinct from cardinality(p_ids) then
    raise exception 'Previsioni non valide o già incassate' using errcode = '22023';
  end if;
  if v_items <> 1 then
    raise exception 'Le previsioni devono essere dello stesso cliente' using errcode = '22023';
  end if;
  return v_item;
end;
$$;

-- "Incassato": per OGNI previsione crea il suo movimento di entrata (stessa data, conto e categoria; importo e
-- commento propri) e la aggancia; il mese previsto resta. Tutte o nessuna.
-- p_items: [{ "id": 1, "amount": 4480, "comment": "Incasso di dicembre 2026" }]. Restituisce gli id dei movimenti.
create function public.collect_revenue(p_date date, p_account bigint, p_category bigint, p_items jsonb)
returns bigint[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_item bigint;
  v_line record;
  v_tx bigint;
  v_result bigint[] := '{}';
begin
  if p_date is null or p_account is null or p_category is null then
    raise exception 'Data, conto e categoria sono obbligatori' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Previsioni non valide o già incassate' using errcode = '22023';
  end if;
  select coalesce(array_agg(i.id), '{}') into v_ids from jsonb_to_recordset(p_items) as i(id bigint);
  v_item := public.lock_open_forecasts(v_ids);
  if exists (select 1 from jsonb_to_recordset(p_items) as i(amount numeric) where i.amount is null or i.amount <= 0) then
    raise exception 'L''importo deve essere maggiore di zero' using errcode = '22023';
  end if;
  if not exists (select 1 from public.categories where id = p_category and budget_item_id = v_item) then
    raise exception 'La categoria non è di questo cliente' using errcode = '22023';
  end if;
  for v_line in select * from jsonb_to_recordset(p_items) as i(id bigint, amount numeric, comment text) loop
    insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
    values ('income', p_date, v_line.amount, p_account, p_category, v_item, v_line.comment)
    returning id into v_tx;
    update public.revenue_forecasts set transaction_id = v_tx where id = v_line.id;
    v_result := v_result || v_tx;
  end loop;
  return v_result;
end;
$$;

-- Aggancia una previsione aperta a un'entrata già registrata dello stesso cliente. Non crea movimenti.
create function public.link_revenue_forecast(p_id bigint, p_transaction bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item bigint;
  v_tx public.transactions%rowtype;
begin
  v_item := public.lock_open_forecasts(array[p_id]);
  select * into v_tx from public.transactions where id = p_transaction for share;
  if not found or v_tx.type <> 'income' or v_tx.budget_item_id is distinct from v_item then
    raise exception 'Il movimento non è un''entrata di questo cliente' using errcode = '22023';
  end if;
  if exists (select 1 from public.revenue_forecasts where transaction_id = v_tx.id) then
    raise exception 'Il movimento è già agganciato a un''altra previsione' using errcode = '22023';
  end if;
  update public.revenue_forecasts set transaction_id = v_tx.id where id = p_id;
end;
$$;

-- Sposta le previsioni indicate e POI chiude il mese, nella stessa transazione: il mese chiuso tiene solo ciò
-- che non è stato spostato. p_moves: [{ "id": 1, "year": 2027, "month": 1 }].
create function public.close_month_and_move(p_year int, p_month int, p_moves jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_move record;
begin
  if p_year is null or p_month is null or jsonb_typeof(coalesce(p_moves, '[]')) <> 'array' then
    raise exception 'Dati di chiusura non validi' using errcode = '22023';
  end if;
  for v_move in select * from jsonb_to_recordset(coalesce(p_moves, '[]')) as m(id bigint, year int, month int) loop
    update public.revenue_forecasts
       set collection_year = v_move.year, collection_month = v_move.month
     where id = v_move.id and transaction_id is null and lost_at is null and collection_year = p_year and collection_month = p_month
       and (v_move.year, v_move.month) is distinct from (p_year, p_month);
    if not found then
      raise exception 'Previsione da spostare non valida' using errcode = '22023';
    end if;
  end loop;
  insert into public.closed_months (year, month) values (p_year, p_month) on conflict (year, month) do nothing;
end;
$$;

revoke all on function public.guard_revenue_forecast() from public, anon;
revoke all on function public.sync_forecasts_with_transaction() from public, anon;
revoke all on function public.remove_forecast_from_closed_month() from public, anon;
revoke all on function public.prevent_moving_collected_category() from public, anon;
revoke all on function public.prevent_archiving_with_open_forecasts() from public, anon;
revoke all on function public.create_client(text, numeric, date) from public, anon;
revoke all on function public.lock_open_forecasts(bigint[]) from public, anon;
revoke all on function public.collect_revenue(date, bigint, bigint, jsonb) from public, anon;
revoke all on function public.link_revenue_forecast(bigint, bigint) from public, anon;
revoke all on function public.close_month_and_move(int, int, jsonb) from public, anon;
grant execute on function public.create_client(text, numeric, date) to authenticated;
grant execute on function public.lock_open_forecasts(bigint[]) to authenticated;
grant execute on function public.collect_revenue(date, bigint, bigint, jsonb) to authenticated;
grant execute on function public.link_revenue_forecast(bigint, bigint) to authenticated;
grant execute on function public.close_month_and_move(int, int, jsonb) to authenticated;
