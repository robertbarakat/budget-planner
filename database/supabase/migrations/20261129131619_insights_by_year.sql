-- Le analisi IA sono per anno, non per mese: la colonna `month` (data) diventa `year` (intero). La tabella è vuota.
alter table public.insights drop constraint insights_month_first_day;
alter table public.insights alter column month type smallint using extract(year from month)::smallint;
alter table public.insights rename column month to year;
alter table public.insights add constraint insights_year_range check (year between 2000 and 2100);
