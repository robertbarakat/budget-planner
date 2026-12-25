-- Tasse automatiche (passo 3).
-- 1) Ogni acconto dell'F24 porta scritto se è il primo o il secondo: la data non serve più a riconoscerlo.
-- 2) Una rata può cadere nello stesso giorno dell'importo intero: l'unicità vale per scadenze singole e rate separatamente.
-- 3) tax_snapshot: tutti i dati del calcolo in una sola lettura coerente, con la loro versione.
-- 4) sync_taxes: scadenze F24 e righe di budget delle imposte in una sola transazione, tutto o niente.
-- 5) save_installment_plan, cancel_installment_plan, pay_f24: rateizzare, annullare e registrare un F24 in una sola transazione.
-- Le formule fiscali restano nell'app (shared/ e frontend/src/lib): qui solo letture, controlli e scritture.

-- 1) Posizione dell'acconto -----------------------------------------------------------------------------------------
alter table public.f24_deadlines add column advance_position smallint;

update public.f24_deadlines d
   set advance_position = case d.due_date when t.first_advance_due_date then 1 when t.second_advance_due_date then 2 end
  from public.tax_parameters t
 where t.year = d.reference_year
   and d.installment_id is null
   and d.tax_type in ('substitute_tax_advance', 'inps_advance');

alter table public.f24_deadlines add constraint f24_deadlines_advance_position_check check (
  advance_position is null
  or (advance_position in (1, 2) and installment_id is null and tax_type in ('substitute_tax_advance', 'inps_advance'))
);

-- Un acconto scritto senza posizione la prende dalla data dei parametri di quel momento; dopo non cambia più.
create function public.set_f24_advance_position()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.advance_position is null and new.installment_id is null
     and new.tax_type in ('substitute_tax_advance', 'inps_advance') then
    select case new.due_date when t.first_advance_due_date then 1 when t.second_advance_due_date then 2 end
      into new.advance_position
      from public.tax_parameters t where t.year = new.reference_year;
  end if;
  return new;
end;
$$;
revoke all on function public.set_f24_advance_position() from public, anon;
create trigger f24_deadlines_set_advance_position
  before insert on public.f24_deadlines
  for each row execute function public.set_f24_advance_position();

-- Un importo intero si può scrivere a zero («quest'acconto non lo verso»): non si paga e non si collega a un movimento.
alter table public.f24_deadlines drop constraint f24_deadlines_amount_check;
alter table public.f24_deadlines add constraint f24_deadlines_amount_check check (
  amount > 0 or (amount = 0 and installment_id is null and transaction_id is null)
);

-- 2) Unicità --------------------------------------------------------------------------------------------------------
alter table public.f24_deadlines drop constraint f24_deadlines_year_tax_due_key;
create unique index f24_deadlines_single_key on public.f24_deadlines (reference_year, tax_type, due_date) where installment_id is null;
create unique index f24_deadlines_advance_key on public.f24_deadlines (reference_year, tax_type, advance_position) where advance_position is not null;
create unique index f24_deadlines_installment_key on public.f24_deadlines (installment_id) where installment_id is not null;

-- Righe rateizzate dall'F24: capitale intero (l'ultima rata assorbe i centesimi) e importo a mano sostituito, da rimettere annullando.
alter table public.installment_lines
  add column total_amount numeric(12,2) check (total_amount > 0),
  add column replaced_manual_amount numeric(12,2) check (replaced_manual_amount > 0);

-- Modifica di una rata dal calendario: segue anche il totale del suo tributo, così riaprendo «Modifica» si riparte da lì.
create or replace function public.edit_installment_rate(p_rows jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  item record;
  old_principal numeric(12,2);
  rate_plan public.installments.plan_id%type;
begin
  for item in
    select * from jsonb_to_recordset(p_rows) as r(id bigint, principal numeric(12,2), interest numeric(12,2), interest_manual boolean)
  loop
    select i.principal, i.plan_id into old_principal, rate_plan from public.installments i where i.id = item.id for update;
    if not found then
      raise exception 'Rata non trovata' using errcode = '22023';
    end if;
    if exists (select 1 from public.f24_deadlines d where d.installment_id = item.id and d.transaction_id is not null) then
      raise exception 'Quella rata è già versata: non si modifica' using errcode = '22023';
    end if;
    update public.installments
      set principal = item.principal, interest = item.interest, amount = item.principal + item.interest, is_interest_manual = item.interest_manual,
          is_principal_manual = is_principal_manual or item.principal <> old_principal
      where id = item.id;
    update public.f24_deadlines set amount = item.principal + item.interest, is_amount_manual = true where installment_id = item.id;
    update public.installment_lines l set total_amount = l.total_amount + item.principal - old_principal
      from public.installments i
      where i.id = item.id and l.plan_id = i.plan_id and l.tax_type = i.tax_type and l.reference_year = i.reference_year and l.total_amount is not null;
    update public.installment_plans set total_amount = total_amount + item.principal - old_principal where id = rate_plan;
  end loop;
end;
$$;

grant execute on function public.edit_installment_rate(jsonb) to authenticated;

-- 3) Lettura unica --------------------------------------------------------------------------------------------------
create function public.tax_snapshot()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with professional as (
    select i.id from public.budget_items i join public.macro_areas m on m.id = i.macro_area_id where m.is_professional
  ), data as (
    select jsonb_build_object(
      'parameters', (select coalesce(jsonb_agg(to_jsonb(t) order by t.year), '[]') from public.tax_parameters t),
      'deadlines', (select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]') from public.f24_deadlines d),
      'installments', (select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]') from public.installments i),
      'credits', (select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]') from public.tax_credits c),
      'closed_months', (select coalesce(jsonb_agg(jsonb_build_object('year', c.year, 'month', c.month) order by c.year, c.month), '[]') from public.closed_months c),
      'incomes', (select coalesce(jsonb_agg(jsonb_build_object('date', x.transaction_date, 'amount', x.amount) order by x.transaction_date), '[]')
                    from (select t.transaction_date, sum(t.amount) as amount from public.transactions t
                           where t.type = 'income' and t.budget_item_id in (select id from professional) group by t.transaction_date) x),
      'forecast', (select coalesce(jsonb_agg(jsonb_build_object('year', x.year, 'month', x.month, 'amount', x.amount) order by x.year, x.month), '[]')
                     from (select b.year, b.month, sum(b.amount) as amount from public.budget_entries b
                             join public.budget_items i on i.id = b.budget_item_id
                            where i.kind = 'income' and i.id in (select id from professional) group by b.year, b.month) x),
      'roles', (select coalesce(jsonb_object_agg(i.tax_role, i.id), '{}') from public.budget_items i where i.tax_role is not null),
      'tax_entries', (select coalesce(jsonb_agg(jsonb_build_object('budget_item_id', b.budget_item_id, 'year', b.year, 'month', b.month, 'amount', b.amount) order by b.id), '[]')
                        from public.budget_entries b where b.source = 'tax')
    ) as j
  )
  select j || jsonb_build_object('version', md5(j::text)) from data
$$;
revoke all on function public.tax_snapshot() from public, anon;
grant execute on function public.tax_snapshot() to authenticated;

-- 4) Aggiornamento automatico ---------------------------------------------------------------------------------------
-- p_version: versione di tax_snapshot su cui è stato fatto il calcolo; se nel frattempo i dati sono cambiati non scrive (40001).
-- p_changes: {"create":[{reference_year,tax_type,due_date,amount,advance_position,installment_id}],
--             "update":[{id,due_date,amount}], "delete":[id]}
-- p_years / p_entries: anni di cui riscrivere le righe `tax` dei mesi aperti; p_entries null = budget invariato.
create function public.sync_taxes(p_version text, p_changes jsonb, p_years integer[], p_entries jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row record;
  v_old public.f24_deadlines%rowtype;
  v_rate public.installments%rowtype;
begin
  if p_version is null or p_changes is null or jsonb_typeof(p_changes) <> 'object'
     or (p_entries is not null and (jsonb_typeof(p_entries) <> 'array' or p_years is null)) then
    raise exception 'Dati del ricalcolo non validi' using errcode = '22023';
  end if;
  -- Una scrittura alla volta: pagamenti, importi a mano e chiusure di mese aspettano (o sono già visibili qui).
  lock table public.f24_deadlines, public.closed_months, public.budget_entries in share row exclusive mode;
  if public.tax_snapshot() ->> 'version' <> p_version then
    raise exception 'I dati sono cambiati durante il calcolo' using errcode = '40001';
  end if;

  for v_row in select d.* from jsonb_array_elements_text(coalesce(p_changes -> 'delete', '[]')) x(id)
                 left join public.f24_deadlines d on d.id = x.id::bigint loop
    if v_row.id is null or v_row.transaction_id is not null or v_row.is_amount_manual or v_row.installment_id is not null
       or exists (select 1 from public.closed_months c where c.year = extract(year from v_row.due_date) and c.month = extract(month from v_row.due_date)) then
      raise exception 'Questa scadenza F24 non si può togliere' using errcode = '22023';
    end if;
    delete from public.f24_deadlines where id = v_row.id;
  end loop;

  for v_row in select * from jsonb_to_recordset(coalesce(p_changes -> 'update', '[]')) as x(id bigint, due_date date, amount numeric) loop
    select * into v_old from public.f24_deadlines where id = v_row.id;
    if not found or v_old.transaction_id is not null or v_row.due_date is null or v_row.amount is null
       or (v_old.is_amount_manual and v_row.amount <> v_old.amount)
       or exists (select 1 from public.closed_months c
                   where (c.year, c.month) in ((extract(year from v_old.due_date), extract(month from v_old.due_date)),
                                               (extract(year from v_row.due_date), extract(month from v_row.due_date)))) then
      raise exception 'Questa scadenza F24 non si può aggiornare' using errcode = '22023';
    end if;
    if v_old.installment_id is not null then
      select * into v_rate from public.installments where id = v_old.installment_id;
      if (v_rate.due_date, v_rate.amount) is distinct from (v_row.due_date, v_row.amount) then
        raise exception 'La scadenza di una rata segue la rata' using errcode = '22023';
      end if;
    end if;
    update public.f24_deadlines set due_date = v_row.due_date, amount = v_row.amount where id = v_row.id;
  end loop;

  for v_row in select * from jsonb_to_recordset(coalesce(p_changes -> 'create', '[]'))
                 as x(reference_year integer, tax_type public.tax_type, due_date date, amount numeric, advance_position smallint, installment_id bigint) loop
    if exists (select 1 from public.closed_months c where c.year = extract(year from v_row.due_date) and c.month = extract(month from v_row.due_date)) then
      raise exception 'Il mese della scadenza F24 è chiuso' using errcode = '22023';
    end if;
    insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, advance_position, installment_id)
    values (v_row.reference_year, v_row.tax_type, v_row.due_date, v_row.amount, v_row.advance_position, v_row.installment_id);
  end loop;

  if p_entries is not null then
    if exists (
      select 1 from jsonb_to_recordset(p_entries) as e(budget_item_id bigint, year integer, month integer, amount numeric)
       where e.year is null or e.month is null or e.year <> all (p_years)
          or not exists (select 1 from public.budget_items i where i.id = e.budget_item_id and i.tax_role is not null)
          or exists (select 1 from public.closed_months c where c.year = e.year and c.month = e.month)
    ) then
      raise exception 'Riga di budget delle imposte non valida' using errcode = '22023';
    end if;
    delete from public.budget_entries b
     where b.source = 'tax' and b.year = any (p_years)
       and not exists (select 1 from public.closed_months c where c.year = b.year and c.month = b.month);
    insert into public.budget_entries (budget_item_id, year, month, amount, source)
    select e.budget_item_id, e.year, e.month, e.amount, 'tax'
      from jsonb_to_recordset(p_entries) as e(budget_item_id bigint, year integer, month integer, amount numeric);
  end if;
end;
$$;
revoke all on function public.sync_taxes(text, jsonb, integer[], jsonb) from public, anon;
grant execute on function public.sync_taxes(text, jsonb, integer[], jsonb) to authenticated;

-- 5) Rateizzazioni --------------------------------------------------------------------------------------------------
-- Crea (p_plan_id null) o ricalcola una rateizzazione. Le rate versate le decide il database e non si toccano mai.
-- p_lines: [{tax_type, reference_year, quota, last_number, total_amount}] (total_amount: la somma dei capitali deve tornare).
-- p_rows:  [{number, due_date, tax_type, reference_year, principal, interest, interest_manual}]
-- Le scadenze intere non versate dello stesso saldo o primo acconto escono dal calendario: restano solo le rate.
create function public.save_installment_plan(p_plan_id bigint, p_description text, p_lines jsonb, p_rows jsonb)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan   bigint := p_plan_id;
  v_line   record;
  v_row    record;
  v_rate   public.installments%rowtype;
  v_single public.f24_deadlines%rowtype;
  v_manual numeric;
  v_sum    numeric;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0
     or p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Inserisci almeno una riga da rateizzare' using errcode = '22023';
  end if;
  lock table public.f24_deadlines, public.installments in share row exclusive mode;

  if v_plan is null then
    insert into public.installment_plans (description, total_amount, tax_type, reference_year)
    select p_description, (select sum(r.principal) from jsonb_to_recordset(p_rows) as r(principal numeric)),
           l.tax_type, l.reference_year
      from jsonb_to_recordset(p_lines) as l(tax_type public.tax_type, reference_year integer) limit 1
    returning id into v_plan;
  elsif not exists (select 1 from public.installment_plans where id = v_plan) then
    raise exception 'La rateizzazione non esiste più' using errcode = '22023';
  end if;

  -- Rate non più previste (mai quelle versate), con la loro scadenza.
  for v_rate in
    select i.* from public.installments i
     where i.plan_id = v_plan
       and not exists (select 1 from public.f24_deadlines d where d.installment_id = i.id and d.transaction_id is not null)
       and not exists (select 1 from jsonb_to_recordset(p_rows) as r(number integer, tax_type public.tax_type, reference_year integer)
                        where r.number = i.number and r.tax_type = i.tax_type and r.reference_year = i.reference_year)
  loop
    delete from public.f24_deadlines where installment_id = v_rate.id;
    delete from public.installments where id = v_rate.id;
  end loop;

  for v_row in select * from jsonb_to_recordset(p_rows)
                 as r(number integer, due_date date, tax_type public.tax_type, reference_year integer, principal numeric, interest numeric, interest_manual boolean) loop
    select * into v_rate from public.installments i
     where i.plan_id = v_plan and i.number = v_row.number and i.tax_type = v_row.tax_type and i.reference_year = v_row.reference_year;
    if not found then
      insert into public.installments (plan_id, number, due_date, tax_type, reference_year, principal, interest, amount, is_interest_manual)
      values (v_plan, v_row.number, v_row.due_date, v_row.tax_type, v_row.reference_year, v_row.principal, v_row.interest, v_row.principal + v_row.interest, coalesce(v_row.interest_manual, false))
      returning * into v_rate;
      insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, installment_id)
      values (v_rate.reference_year, v_rate.tax_type, v_rate.due_date, v_rate.amount, v_rate.id);
    elsif not exists (select 1 from public.f24_deadlines d where d.installment_id = v_rate.id and d.transaction_id is not null) then
      -- Piani scritti a quote: capitale e interessi scritti a mano dal calendario vincono sul ricalcolo.
      if exists (select 1 from jsonb_to_recordset(p_lines) as l(tax_type public.tax_type, reference_year integer, total_amount numeric)
                  where l.tax_type = v_row.tax_type and l.reference_year = v_row.reference_year and l.total_amount is null) then
        if v_rate.is_principal_manual then v_row.principal := v_rate.principal; end if;
        if v_rate.is_principal_manual or v_rate.is_interest_manual then v_row.interest := v_rate.interest; end if;
        v_row.interest_manual := v_rate.is_interest_manual;
      end if;
      update public.installments
         set due_date = v_row.due_date, principal = v_row.principal, interest = v_row.interest, amount = v_row.principal + v_row.interest,
             is_interest_manual = coalesce(v_row.interest_manual, false)
       where id = v_rate.id returning * into v_rate;
      update public.f24_deadlines set due_date = v_rate.due_date, amount = v_rate.amount, is_amount_manual = false where installment_id = v_rate.id;
      if not found then
        insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, installment_id)
        values (v_rate.reference_year, v_rate.tax_type, v_rate.due_date, v_rate.amount, v_rate.id);
      end if;
    end if;
  end loop;

  for v_line in select * from jsonb_to_recordset(p_lines)
                  as l(tax_type public.tax_type, reference_year integer, quota numeric, last_number integer, total_amount numeric) loop
    if v_line.total_amount is not null then
      select sum(i.principal) into v_sum from public.installments i
       where i.plan_id = v_plan and i.tax_type = v_line.tax_type and i.reference_year = v_line.reference_year;
      if v_sum is distinct from v_line.total_amount then
        raise exception 'Le rate non tornano con l''importo da rateizzare' using errcode = '22023';
      end if;
    end if;

    -- L'importo intero esce dal calendario: resta una volta sola, nelle rate.
    v_manual := null;
    for v_single in select * from public.f24_deadlines d
                     where d.installment_id is null and d.tax_type = v_line.tax_type and d.reference_year = v_line.reference_year
                       and (d.advance_position = 1 or d.tax_type in ('substitute_tax_balance', 'inps_balance')) loop
      if v_single.transaction_id is not null then
        raise exception 'Questo F24 è già versato: non si può rateizzare' using errcode = '22023';
      end if;
      if v_line.total_amount is not null and v_single.amount <> v_line.total_amount then
        raise exception 'L''F24 è cambiato nel frattempo: riapri «Rateizza» e controlla l''importo' using errcode = '22023';
      end if;
      if v_single.is_amount_manual then v_manual := v_single.amount; end if;
      delete from public.f24_deadlines where id = v_single.id;
    end loop;
    if v_manual is null then
      select l.replaced_manual_amount into v_manual from public.installment_lines l
       where l.plan_id = v_plan and l.tax_type = v_line.tax_type and l.reference_year = v_line.reference_year
         and l.replaced_manual_amount is not null limit 1;
    end if;
    delete from public.installment_lines l
     where l.plan_id = v_plan and l.tax_type = v_line.tax_type and l.reference_year = v_line.reference_year;
    insert into public.installment_lines (plan_id, tax_type, reference_year, quota, last_number, total_amount, replaced_manual_amount)
    values (v_plan, v_line.tax_type, v_line.reference_year, v_line.quota, v_line.last_number, v_line.total_amount, v_manual);
  end loop;
  delete from public.installment_lines l
   where l.plan_id = v_plan
     and not exists (select 1 from jsonb_to_recordset(p_lines) as x(tax_type public.tax_type, reference_year integer)
                      where x.tax_type = l.tax_type and x.reference_year = l.reference_year);

  update public.installment_plans
     set total_amount = (select sum(i.principal) from public.installments i where i.plan_id = v_plan)
   where id = v_plan;
  return v_plan;
end;
$$;
revoke all on function public.save_installment_plan(bigint, text, jsonb, jsonb) from public, anon;
grant execute on function public.save_installment_plan(bigint, text, jsonb, jsonb) to authenticated;

-- Annulla una rateizzazione senza rate versate: tornano gli importi interi (quelli a mano com'erano, gli altri dal calcolo).
create function public.cancel_installment_plan(p_plan_id bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_line public.installment_lines%rowtype;
  v_due  date;
begin
  lock table public.f24_deadlines, public.installments in share row exclusive mode;
  if not exists (select 1 from public.installment_plans where id = p_plan_id) then
    raise exception 'La rateizzazione non esiste più' using errcode = '22023';
  end if;
  if exists (select 1 from public.f24_deadlines d join public.installments i on i.id = d.installment_id
              where i.plan_id = p_plan_id and d.transaction_id is not null) then
    raise exception 'Alcune rate sono già versate: la rateizzazione non si può annullare' using errcode = '22023';
  end if;
  delete from public.f24_deadlines d using public.installments i where i.id = d.installment_id and i.plan_id = p_plan_id;
  delete from public.installments where plan_id = p_plan_id;
  for v_line in select * from public.installment_lines where plan_id = p_plan_id and replaced_manual_amount is not null loop
    select t.first_advance_due_date into v_due from public.tax_parameters t
     where t.year = v_line.reference_year + case when v_line.tax_type in ('substitute_tax_balance', 'inps_balance') then 1 else 0 end;
    if v_due is not null then
      insert into public.f24_deadlines (reference_year, tax_type, due_date, amount, is_amount_manual)
      values (v_line.reference_year, v_line.tax_type, v_due, v_line.replaced_manual_amount, true);
    end if;
  end loop;
  delete from public.installment_plans where id = p_plan_id;
end;
$$;
revoke all on function public.cancel_installment_plan(bigint) from public, anon;
grant execute on function public.cancel_installment_plan(bigint) to authenticated;

-- "Pago": movimenti dell'F24 e collegamento alle scadenze. Se una riga è già versata o l'importo è cambiato, rifiuta tutto.
-- p_movements: [{deadline_id (null per gli interessi), budget_item_id, category_id, amount}]
create function public.pay_f24(p_deadline_ids bigint[], p_date date, p_account_id bigint, p_comment text, p_movements jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
  v_total numeric;
  v_paid  boolean;
  v_row   record;
  v_id    bigint;
  v_done  integer := 0;
begin
  if p_deadline_ids is null or cardinality(p_deadline_ids) = 0 or p_date is null or p_account_id is null
     or p_movements is null or jsonb_typeof(p_movements) <> 'array' then
    raise exception 'Dati del versamento non validi' using errcode = '22023';
  end if;
  perform 1 from public.f24_deadlines where id = any (p_deadline_ids) order by id for update;
  select count(*), sum(amount), bool_or(transaction_id is not null) into v_count, v_total, v_paid
    from public.f24_deadlines where id = any (p_deadline_ids);
  if v_paid then
    raise exception 'Questo F24 risulta già versato' using errcode = '22023';
  end if;
  if v_count <> cardinality(p_deadline_ids)
     or v_total is distinct from (select sum(m.amount) from jsonb_to_recordset(p_movements) as m(amount numeric)) then
    raise exception 'L''F24 è cambiato nel frattempo: riapri «Pago» e controlla l''importo' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_to_recordset(p_movements)
                 as m(deadline_id bigint, budget_item_id bigint, category_id bigint, amount numeric) loop
    insert into public.transactions (type, transaction_date, amount, account_id, category_id, budget_item_id, comment)
    values ('expense', p_date, v_row.amount, p_account_id, v_row.category_id, v_row.budget_item_id, p_comment)
    returning id into v_id;
    if v_row.deadline_id is not null then
      update public.f24_deadlines set transaction_id = v_id where id = v_row.deadline_id and id = any (p_deadline_ids);
    end if;
    v_done := v_done + 1;
  end loop;
  if exists (select 1 from public.f24_deadlines where id = any (p_deadline_ids) and transaction_id is null) then
    raise exception 'Manca il movimento di una riga dell''F24' using errcode = '22023';
  end if;
  return v_done;
end;
$$;
revoke all on function public.pay_f24(bigint[], date, bigint, text, jsonb) from public, anon;
grant execute on function public.pay_f24(bigint[], date, bigint, text, jsonb) to authenticated;

-- "Scala": come prima, ma riconosce gli acconti dalla posizione; le rate contano anche se la rateizzazione è archiviata.
create or replace function public.apply_tax_credit(
  p_year      integer,
  p_tax       public.credit_tax,
  p_first     numeric,
  p_second    numeric,
  p_deadlines jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type      public.tax_type := (p_tax::text || '_advance')::public.tax_type;
  v_first_due date;
  v_second_due date;
  v_old       public.tax_credits%rowtype;
  v_line      record;
  v_found     public.f24_deadlines%rowtype;
begin
  if p_year is null or p_tax is null or p_first is null or p_second is null or p_first < 0 or p_second < 0 then
    raise exception 'Importo da scalare non valido' using errcode = '22023';
  end if;
  if p_deadlines is null or jsonb_typeof(p_deadlines) <> 'array' then
    raise exception 'p_deadlines deve essere un array JSON' using errcode = '22023';
  end if;
  select t.first_advance_due_date, t.second_advance_due_date into v_first_due, v_second_due
  from public.tax_parameters t where t.year = p_year;
  if v_first_due is null or v_second_due is null then
    raise exception 'Mancano i parametri fiscali del %', p_year using errcode = '22023';
  end if;

  select * into v_old from public.tax_credits where year = p_year and tax = p_tax for update;

  if exists (
    select 1 from public.f24_deadlines d
    where d.reference_year = p_year and d.tax_type = v_type and d.transaction_id is not null
      and ((d.advance_position = 1 and p_first <> coalesce(v_old.first_amount, 0))
        or (d.advance_position = 2 and p_second <> coalesce(v_old.second_amount, 0)))
  ) then
    raise exception 'Quell''F24 è già versato: il credito scalato non si può più cambiare' using errcode = '22023';
  end if;
  if p_first > 0 and p_first <> coalesce(v_old.first_amount, 0) and exists (
    select 1 from public.installments i
    where i.reference_year = p_year and i.tax_type = v_type
  ) then
    raise exception 'Il primo acconto è già rateizzato: il credito si scala sul secondo' using errcode = '22023';
  end if;

  insert into public.tax_credits as c (year, tax, first_amount, second_amount)
  values (p_year, p_tax, p_first, p_second)
  on conflict (year, tax) do update set first_amount = excluded.first_amount, second_amount = excluded.second_amount;

  for v_line in select * from jsonb_to_recordset(p_deadlines) as x(due_date date, amount numeric) loop
    if v_line.due_date is null or v_line.amount is null or v_line.amount < 0
       or v_line.due_date not in (v_first_due, v_second_due) then
      raise exception 'Scadenza non valida' using errcode = '22023';
    end if;
    select * into v_found from public.f24_deadlines d
    where d.reference_year = p_year and d.tax_type = v_type and d.installment_id is null
      and d.advance_position = case when v_line.due_date = v_first_due then 1 else 2 end;
    if found then
      if v_found.transaction_id is null and not v_found.is_amount_manual and v_found.installment_id is null then
        if v_line.amount = 0 then
          delete from public.f24_deadlines where id = v_found.id;
        else
          update public.f24_deadlines set amount = v_line.amount where id = v_found.id;
        end if;
      end if;
    -- Si ricrea una scadenza mancante solo se il calendario di quell'anno è già stato generato.
    elsif v_line.amount > 0 and exists (
      select 1 from public.f24_deadlines d where d.due_date between make_date(p_year, 1, 1) and make_date(p_year, 12, 31)
    ) then
      insert into public.f24_deadlines (reference_year, tax_type, due_date, amount)
      values (p_year, v_type, v_line.due_date, v_line.amount);
    end if;
  end loop;
end;
$$;
