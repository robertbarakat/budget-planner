-- Passaggio d'anno delle tasse.
-- 1) Percentuali degli acconti distinte per imposta sostitutiva e INPS. I valori esistenti si copiano in entrambe: nessuna cifra cambia.
-- 2) Credito (versato in eccesso) dell'anno prima, separato per tributo: importo scrivibile a mano e quanto l'utente ha deciso
--    di scalare sui due acconti. Il credito calcolato non si salva: si ricava dai dati.

alter table public.tax_parameters rename column first_advance_percent to substitute_tax_first_advance_percent;
alter table public.tax_parameters rename column second_advance_percent to substitute_tax_second_advance_percent;
alter table public.tax_parameters
  add column inps_first_advance_percent numeric(5,2) not null default 50 check (inps_first_advance_percent between 0 and 100),
  add column inps_second_advance_percent numeric(5,2) not null default 50 check (inps_second_advance_percent between 0 and 100);
update public.tax_parameters
   set inps_first_advance_percent = substitute_tax_first_advance_percent,
       inps_second_advance_percent = substitute_tax_second_advance_percent;

create type public.credit_tax as enum ('substitute_tax', 'inps');

create table public.tax_credits (
  id            bigint generated always as identity primary key,
  -- Anno in cui il credito si usa (quello dopo l'anno che lo ha generato).
  year          smallint          not null check (year between 2000 and 2100),
  tax           public.credit_tax not null,
  -- Credito scritto a mano: se c'è vale al posto del calcolo.
  manual_amount numeric(12,2)     check (manual_amount >= 0),
  -- Quanto l'utente ha deciso di scalare da primo e secondo acconto ("Scala"); zero = non applicato.
  first_amount  numeric(12,2)     not null default 0 check (first_amount >= 0),
  second_amount numeric(12,2)     not null default 0 check (second_amount >= 0),
  created_at    timestamptz       not null default now(),
  constraint tax_credits_year_tax_key unique (year, tax)
);

alter table public.tax_credits enable row level security;
revoke all on public.tax_credits from anon;
create policy tax_credits_owner on public.tax_credits
  for all to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);

-- "Scala" (e il suo annullamento, con importi a zero): salva quanto scalare e allinea, nella stessa transazione, le scadenze
-- F24 degli acconti di quel tributo. Non tocca mai scadenze versate, scritte a mano o a rate.
-- p_deadlines: [{"due_date": "2027-06-30", "amount": 1234.50}], nuovi importi degli acconti (0 = scadenza da togliere).
create function public.apply_tax_credit(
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
      and ((d.due_date = v_first_due and p_first <> coalesce(v_old.first_amount, 0))
        or (d.due_date = v_second_due and p_second <> coalesce(v_old.second_amount, 0)))
  ) then
    raise exception 'Quell''F24 è già versato: il credito scalato non si può più cambiare' using errcode = '22023';
  end if;
  if p_first > 0 and p_first <> coalesce(v_old.first_amount, 0) and exists (
    select 1 from public.installments i join public.installment_plans p on p.id = i.plan_id
    where not p.archived and i.reference_year = p_year and i.tax_type = v_type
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
    where d.reference_year = p_year and d.tax_type = v_type and d.due_date = v_line.due_date;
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

revoke all on function public.apply_tax_credit(integer, public.credit_tax, numeric, numeric, jsonb) from public, anon;
grant execute on function public.apply_tax_credit(integer, public.credit_tax, numeric, numeric, jsonb) to authenticated;
