-- INU-77: sex in the clinical record and the saved nutrition-needs calculations. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

-- Eva: no app, no email. Joana: in the app.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now());
insert into public.clinical_records (patient_id, height_cm) values
  ('10000000-0000-0000-0000-000000000001', 162.0),
  ('10000000-0000-0000-0000-000000000002', 170.0);

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

-- A valid calculation for a patient, to change one value at a time in the limit checks.
create function pg_temp.save(p_patient text, p_weight numeric = 78.4, p_height numeric = 162.0, p_age int = 46,
                             p_waist numeric = 91.0, p_factor numeric = 1.2, p_kcal int = 1450,
                             p_protein numeric = 25, p_carbs numeric = 45, p_fat numeric = 30) returns void
language sql as $$
  insert into public.nutrition_assessments (patient_id, weight_kg, height_cm, sex, age_years, waist_cm, activity_factor,
                                            objective, glp1, target_kcal, protein_pct, carbs_pct, fat_pct)
  values (p_patient::uuid, p_weight, p_height, 'female', p_age, p_waist, p_factor, 'lose', false, p_kcal,
          p_protein, p_carbs, p_fat);
$$;

-- ---------------------------------------------------------------------------
-- Sex in the clinical record
-- ---------------------------------------------------------------------------
select is((select sex from public.clinical_records where patient_id = '10000000-0000-0000-0000-000000000001'), null,
          'sex is empty until the professional sets it');
select throws_ok(
  $$update public.clinical_records set sex = 'other' where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '22P02', null, 'sex outside the list is refused');

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
update public.clinical_records set sex = 'female' where patient_id = '10000000-0000-0000-0000-000000000001';
update public.clinical_records set sex = 'male' where patient_id = '10000000-0000-0000-0000-000000000002';
select is((select sex::text from public.clinical_records where patient_id = '10000000-0000-0000-0000-000000000001'), 'female',
          'the professional sets the sex of a patient without the app');
select is((select sex::text from public.clinical_records where patient_id = '10000000-0000-0000-0000-000000000002'), 'male',
          'and of an active patient');

-- ---------------------------------------------------------------------------
-- The professional saves and reads calculations, with or without the app
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001')$$,
                'the professional saves a calculation for a patient without the app');
select lives_ok(
  $$insert into public.nutrition_assessments (patient_id, assessed_on, weight_kg, height_cm, sex, age_years, waist_cm,
      activity_factor, objective, glp1, target_kcal, protein_pct, carbs_pct, fat_pct)
    values ('10000000-0000-0000-0000-000000000002', current_date - 30, 92.0, 170.0, 'male', 52, null,
            1.55, 'maintain', true, 2300, 27.5, 43.5, 29)$$,
  'and for an active patient, without a waist and with GLP-1');
select is((select count(*)::int from public.nutrition_assessments), 2, 'she reads the calculations of her patients');
select is((select assessed_on from public.nutrition_assessments where patient_id = '10000000-0000-0000-0000-000000000001'),
          current_date, 'the date defaults to today');

select is_empty(
  $$update public.nutrition_assessments set target_kcal = 1600 returning id$$,
  'a saved calculation cannot be changed');

-- ---------------------------------------------------------------------------
-- Values outside the limits are refused
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_weight => 0)$$,
                 '23514', null, 'weight must be positive');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_height => -1)$$,
                 '23514', null, 'height must be positive');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_age => 0)$$,
                 '23514', null, 'age must be positive');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_waist => 0)$$,
                 '23514', null, 'waist, when given, must be positive');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_factor => 0.9)$$,
                 '23514', null, 'activity factor below 1 is refused');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_factor => 2.6)$$,
                 '23514', null, 'activity factor above 2.5 is refused');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_kcal => 0)$$,
                 '23514', null, 'target kcal must be positive');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_protein => 30)$$,
                 '23514', null, 'the three percentages must add up to 100');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001', p_protein => -10, p_carbs => 80)$$,
                 '23514', null, 'a percentage cannot be negative');

-- ---------------------------------------------------------------------------
-- Without the second step, another professional, the patient, signed out: nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is_empty($$select * from public.nutrition_assessments$$, 'without the second step she reads nothing');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000001')$$,
                 '42501', null, 'and saves nothing');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is_empty($$select * from public.nutrition_assessments$$, 'another professional reads nothing');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select is_empty($$select * from public.nutrition_assessments$$, 'the patient never reads her calculations');
select throws_ok($$select pg_temp.save('10000000-0000-0000-0000-000000000002')$$,
                 '42501', null, 'and never writes one');
reset role;

-- ---------------------------------------------------------------------------
-- The professional deletes a calculation saved by mistake
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
delete from public.nutrition_assessments where patient_id = '10000000-0000-0000-0000-000000000001';
reset role;
select is((select count(*)::int from public.nutrition_assessments), 1, 'the professional deletes a calculation');

select * from finish();
rollback;
