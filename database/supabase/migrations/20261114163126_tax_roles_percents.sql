-- Sezione fiscale: ruolo fiscale delle voci di budget e percentuali degli acconti per anno (solo struttura).
create type public.tax_role as enum ('substitute_tax', 'inps', 'substitute_tax_interest', 'inps_interest');

alter table public.budget_items add column tax_role public.tax_role;
create unique index budget_items_tax_role_key on public.budget_items (tax_role) where tax_role is not null;

alter table public.tax_parameters
  add column first_advance_percent numeric(5,2) not null default 50 check (first_advance_percent between 0 and 100),
  add column second_advance_percent numeric(5,2) not null default 50 check (second_advance_percent between 0 and 100);
