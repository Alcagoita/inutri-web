-- INU-42: Auchan as a supermarket; sugars, saturated fat and calcium per 100 g on foods.
-- Decided by Inês Nascimento on 1 December 2026 (docs/decisoes.md and docs/modelo-de-dados.md in inutri, INU-41).
-- The new values are nullable: null means "not known", never 0 (the INSA table has no calcium for some foods).

alter type public.supermarket add value if not exists 'auchan' before 'intermarche';

alter table public.foods
  add column sugars_g numeric(6, 2) check (sugars_g >= 0),
  add column saturated_fat_g numeric(6, 2) check (saturated_fat_g >= 0),
  add column calcium_mg numeric(7, 2) check (calcium_mg >= 0);

comment on column public.foods.sugars_g is 'Per 100 g; part of carbs_g. Null = not known.';
comment on column public.foods.saturated_fat_g is 'Per 100 g; part of fat_g. Null = not known.';
comment on column public.foods.calcium_mg is 'Per 100 g, in mg. Null = not known.';
