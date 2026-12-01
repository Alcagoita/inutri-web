-- INU-42: sugars, saturated fat and calcium on foods, and Auchan as a supermarket. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select lives_ok(
  $$insert into public.foods (name, section, kcal) values ('Sem valores novos (inventado)', 'outros', 10)$$,
  'a food can leave sugars, saturated fat and calcium empty');

select is(
  (select row(sugars_g, saturated_fat_g, calcium_mg)::text from public.foods where name = 'Sem valores novos (inventado)'),
  '(,,)',
  'empty values stay empty, not 0');

select lives_ok(
  $$insert into public.foods (name, section, kcal, carbs_g, sugars_g, fat_g, saturated_fat_g, calcium_mg)
    values ('Iogurte com valores (inventado)', 'laticinios', 60, 5, 4.5, 2.5, 1.6, 120.5)$$,
  'a food stores sugars, saturated fat and calcium');

select throws_ok(
  $$insert into public.foods (name, section, kcal, sugars_g) values ('Negativo (inventado)', 'outros', 10, -1)$$,
  '23514', null, 'sugars cannot be negative');

select throws_ok(
  $$insert into public.foods (name, section, kcal, calcium_mg) values ('Negativo (inventado)', 'outros', 10, -0.5)$$,
  '23514', null, 'calcium cannot be negative');

select lives_ok(
  $$insert into public.food_supermarkets (food_id, supermarket)
    select id, 'auchan' from public.foods where name = 'Iogurte com valores (inventado)'$$,
  'Auchan is a supermarket');

select * from finish();
rollback;
