-- INU-81: the patient plan of each meal and the professional's contacts (INU-80). Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'rita.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

-- Joana and Rita: both in the app, both patients of Prof A. Eva: no app.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Rita Matos', 'rita.m@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c2', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null);

-- One food from the INSA table, one typed by hand.
insert into public.foods (id, name, section, kcal, protein_g, carbs_g, fat_g, fibre_g, source) values
  ('20000000-0000-0000-0000-000000000001', 'Iogurte natural (inventado)', 'laticinios', 60, 4, 5, 2.5, 0, 'insa'),
  ('20000000-0000-0000-0000-000000000002', 'Aveia (inventado)', 'cereais', 380, 13, 60, 7, 10, 'manual');

insert into public.plans (id, patient_id, start_date, end_date) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-31'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', '2026-12-01', '2026-12-31');
insert into public.plan_versions (id, plan_id, version) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1),
  ('31000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 1);

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- The professional writes the patient plan: time, text and show_nutrition
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');

select lives_ok(
  $$insert into public.plan_meals (id, plan_version_id, name, position, "time", patient_text, show_nutrition) values
      ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Pequeno-almoço', 1, '08:00', null, true),
      ('32000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'Lanche', 2, '10:30', 'Uma peça de fruta', false)$$,
  'the professional writes the time, the text and show_nutrition of each meal');
select lives_ok(
  $$insert into public.plan_items (plan_meal_id, food_id, grams) values
      ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 125),
      ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 40),
      ('32000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 30)$$,
  'and the calculations');
select lives_ok(
  $$update public.plan_meals set "time" = '08:30', patient_text = 'Iogurte com aveia'
    where id = '32000000-0000-0000-0000-000000000001'$$,
  'she edits the time and the text');
select lives_ok(
  $$update public.plan_meals set patient_text = null where id = '32000000-0000-0000-0000-000000000001'$$,
  'and sets the text back to null, so the meal follows the calculations again');
select lives_ok(
  $$insert into public.plan_meals (plan_version_id, name, position, "time", show_nutrition) values
      ('31000000-0000-0000-0000-000000000003', 'Almoço', 1, '13:00', false)$$,
  'she writes the patient plan of a patient without the app too');
select results_eq(
  $$select "time"::text, patient_text, show_nutrition from public.plan_meals
    where plan_version_id = '31000000-0000-0000-0000-000000000001' order by position$$,
  $$values ('08:30:00', null::text, true), ('10:30:00', 'Uma peça de fruta', false)$$,
  'she reads the patient plan back');
select is((select show_nutrition from public.plan_meals where id = '32000000-0000-0000-0000-000000000001'), true,
          'show_nutrition is true unless she turns it off');

-- The values are written only when publishing, never by hand.
select throws_ok(
  $$insert into public.plan_meals (plan_version_id, name, position, kcal) values
      ('31000000-0000-0000-0000-000000000001', 'Ceia', 3, 100)$$,
  '42501', null, 'nobody writes a meal value by hand on insert');
select throws_ok(
  $$update public.plan_meals set kcal = 100, insa_source = true where id = '32000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'nor on update');
select throws_ok($$select kcal from public.plan_meals$$, '42501', null,
                 'the values are not read straight from plan_meals');
select results_eq(
  $$select kcal, insa_source from public.plan_meal_values where plan_version_id = '31000000-0000-0000-0000-000000000001'$$,
  $$values (null::numeric, null::boolean), (null::numeric, null::boolean)$$,
  'in a draft the stored values are null');

-- ---------------------------------------------------------------------------
-- Publishing stores each meal's values from plan_version_totals
-- ---------------------------------------------------------------------------
update public.plan_versions set status = 'published', published_at = now()
  where id = '31000000-0000-0000-0000-000000000001';

-- 125 g yoghurt + 40 g oats: 227 kcal, 10,2 g protein, 30,3 g carbs, 5,9 g fat; the yoghurt is from INSA.
select results_eq(
  $$select kcal, protein_g, carbs_g, fat_g, insa_source from public.plan_meal_values
    where plan_meal_id = '32000000-0000-0000-0000-000000000001'$$,
  $$values (227.0::numeric, 10.2::numeric, 30.3::numeric, 5.9::numeric, true)$$,
  'publishing stores the meal values and the INSA source');
-- 30 g oats: 114 kcal, typed by hand.
select results_eq(
  $$select kcal, insa_source from public.plan_meal_values where plan_meal_id = '32000000-0000-0000-0000-000000000002'$$,
  $$values (114.0::numeric, false)$$,
  'a meal with no INSA food has insa_source false');
select is((select count(*)::int from public.plan_meal_values where plan_version_id = '31000000-0000-0000-0000-000000000001'), 2,
          'the professional reads the values of every meal, show_nutrition or not');

-- A new draft (version 2) copies the patient plan; its values start null.
reset role;
insert into public.plan_versions (id, plan_id, version) values
  ('31000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 2);
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$insert into public.plan_meals (id, plan_version_id, name, position, "time", patient_text, show_nutrition) values
      ('32000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000002', 'Pequeno-almoço', 1, '08:30', 'Rascunho', true)$$,
  'she writes a new draft');

-- A food edited after publishing does not change the stored values.
reset role;
update public.foods set kcal = 70 where id = '20000000-0000-0000-0000-000000000001';
select is((select kcal from public.plan_meals where id = '32000000-0000-0000-0000-000000000001'), 227.0::numeric,
          'editing a food later does not change the values stored at publishing');

-- ---------------------------------------------------------------------------
-- The patient reads the published patient plan, values only with show_nutrition
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');

select results_eq(
  $$select name, "time"::text, patient_text, show_nutrition from public.plan_meals order by position$$,
  $$values ('Pequeno-almoço', '08:30:00', null::text, true), ('Lanche', '10:30:00', 'Uma peça de fruta', false)$$,
  'the patient reads the patient plan of her published version, never the draft');
select results_eq(
  $$select plan_meal_id, kcal from public.plan_meal_values$$,
  $$values ('32000000-0000-0000-0000-000000000001'::uuid, 227.0::numeric)$$,
  'she reads the values only of the meal with show_nutrition true');
select is_empty(
  $$select 1 from public.plan_meal_values where plan_meal_id = '32000000-0000-0000-0000-000000000002'$$,
  'she does not read the values of a meal with show_nutrition false');
select throws_ok($$select kcal from public.plan_meals$$, '42501', null,
                 'nor straight from plan_meals');
select is_empty($$select 1 from public.plan_meals where plan_version_id = '31000000-0000-0000-0000-000000000002'$$,
                'she does not read the meals of a draft');
select is_empty($$select 1 from public.plan_meal_values where plan_version_id = '31000000-0000-0000-0000-000000000002'$$,
                'nor their values');
select is((select count(*)::int from public.plan_items), 3, 'she still reads the calculations of her published version');

-- She writes nothing.
select throws_ok(
  $$insert into public.plan_meals (plan_version_id, name, position) values
      ('31000000-0000-0000-0000-000000000001', 'Ceia', 3)$$,
  '42501', null, 'the patient adds no meal');
update public.plan_meals set show_nutrition = true, patient_text = 'Mudado', "time" = '09:00'
  where id = '32000000-0000-0000-0000-000000000002';
delete from public.plan_meals where id = '32000000-0000-0000-0000-000000000002';

reset role;
select results_eq(
  $$select "time"::text, patient_text, show_nutrition from public.plan_meals where id = '32000000-0000-0000-0000-000000000002'$$,
  $$values ('10:30:00', 'Uma peça de fruta', false)$$,
  'the patient changes and deletes no meal');

-- Another patient of the same professional reads none of it.
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select is_empty($$select 1 from public.plan_meals$$, 'another patient reads no meal');
select is_empty($$select 1 from public.plan_meal_values$$, 'nor any value');

-- Another professional reads none of it either.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is_empty($$select 1 from public.plan_meal_values$$, 'another professional reads no value');

-- Without the second step, the professional reads no value.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is_empty($$select 1 from public.plan_meal_values$$, 'aal1: the professional reads no value');

-- ---------------------------------------------------------------------------
-- The professional's contacts, for the plan PDF
-- ---------------------------------------------------------------------------
update public.professionals set license_number = '0000N', phone = '910000000';  -- aal1: no row changes
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select is((select license_number from public.professionals), null, 'aal1: she does not change her contacts');

select lives_ok(
  $$update public.professionals set license_number = '1234N', phone = '912345678'$$,
  'with the second step she fills her licence number and phone');
select results_eq($$select license_number, phone from public.professionals$$,
                  $$values ('1234N', '912345678')$$, 'and reads them back');
select throws_ok($$update public.professionals set name = 'Outra'$$, '42501', null,
                 'she does not change her name or email');

reset role;
select is((select license_number from public.professionals where id = '00000000-0000-0000-0000-0000000000b1'), null,
          'another professional''s contacts are untouched');

select * from finish();
rollback;
