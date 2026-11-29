-- Suggerimenti di risparmio generati una volta al mese dalla routine IA (un mese = una riga).
-- `payload` ha la forma { summary: testo, items: [{ title, detail, area, monthly_saving }] }: la forma è
-- controllata dall'endpoint (backend/api/ai.ts); qui restano i vincoli minimi (mese valido, oggetto, dimensione).

create table public.insights (
  month      date        primary key,
  payload    jsonb       not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint insights_month_first_day check (month = date_trunc('month', month)::date),
  constraint insights_payload_object check (jsonb_typeof(payload) = 'object'),
  constraint insights_payload_size check (pg_column_size(payload) <= 32768)
);

alter table public.insights enable row level security;
revoke all on public.insights from anon;
create policy insights_owner on public.insights
  for all to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);
