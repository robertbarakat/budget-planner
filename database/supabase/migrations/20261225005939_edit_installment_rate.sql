-- Modifica di una rata non versata dal Calendario F24: capitale e interessi per tributo e importo della scadenza
-- si salvano insieme. Il calcolo delle tasse legge installments.principal.
-- Quanto scritto a mano resta: nessun ricalcolo della rateizzazione lo sovrascrive.
alter table public.installments add column is_principal_manual boolean not null default false;
alter table public.installments add column is_interest_manual boolean not null default false;

create function public.edit_installment_rate(p_rows jsonb)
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
    update public.installment_plans set total_amount = total_amount + item.principal - old_principal where id = rate_plan;
  end loop;
end;
$$;

revoke execute on function public.edit_installment_rate(jsonb) from public, anon;
