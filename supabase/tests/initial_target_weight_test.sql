-- INU-87: initial and target weight on the private clinical record. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
-- Prof A: Ana (active in the app) and Gil (no app).
insert into public.patients (id, professional_id, auth_user_id, name, email, status, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1',
   'Ana Martins', 'ana.m@exemplo.pt', 'active', now());
insert into public.patients (id, professional_id, name) values
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Gil Matos');
insert into public.clinical_records (patient_id) values ('10000000-0000-0000-0000-000000000001');

create function pg_temp.as_professional(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
  )::text, true);
$$;
create function pg_temp.as_patient(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;

select col_type_is('public', 'clinical_records', 'initial_weight_kg', 'numeric(5,1)', 'initial weight in kg, one decimal');
select col_type_is('public', 'clinical_records', 'target_weight_kg', 'numeric(5,1)', 'target weight in kg, one decimal');

-- ---------------------------------------------------------------------------
-- Her professional saves and reads both weights, with or without the app
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select lives_ok(
  $$update public.clinical_records set initial_weight_kg = 82.4, target_weight_kg = 74.0
    where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  'she saves the weights of an active patient');
select lives_ok(
  $$insert into public.clinical_records (patient_id, initial_weight_kg, target_weight_kg)
    values ('10000000-0000-0000-0000-000000000002', 95.0, 88.5)$$,
  'she saves the weights of a patient without the app');
select results_eq(
  $$select initial_weight_kg, target_weight_kg from public.clinical_records order by patient_id$$,
  $$values (82.4::numeric(5,1), 74.0::numeric(5,1)), (95.0::numeric(5,1), 88.5::numeric(5,1))$$,
  'she reads them back');
select lives_ok(
  $$update public.clinical_records set target_weight_kg = null where patient_id = '10000000-0000-0000-0000-000000000002'$$,
  'both are optional');

-- Values outside 20–400 kg are refused.
select throws_ok(
  $$update public.clinical_records set initial_weight_kg = 19.9 where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'initial weight below 20 kg is refused');
select throws_ok(
  $$update public.clinical_records set initial_weight_kg = 400.1 where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'initial weight above 400 kg is refused');
select throws_ok(
  $$update public.clinical_records set target_weight_kg = 0 where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'target weight below 20 kg is refused');
select throws_ok(
  $$update public.clinical_records set target_weight_kg = 401 where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'target weight above 400 kg is refused');
reset role;

-- ---------------------------------------------------------------------------
-- The patient, in the app, never reads or writes them
-- ---------------------------------------------------------------------------
select pg_temp.as_patient('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is_empty($$select initial_weight_kg, target_weight_kg from public.clinical_records$$,
  'the patient never reads her weights from the clinical record');
select is_empty(
  $$update public.clinical_records set target_weight_kg = 60 returning patient_id$$,
  'the patient cannot change her target weight');
reset role;

-- ---------------------------------------------------------------------------
-- Another professional reads nothing and changes nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select is_empty($$select initial_weight_kg, target_weight_kg from public.clinical_records$$,
  'another professional reads no weights');
select is_empty(
  $$update public.clinical_records set target_weight_kg = 60 returning patient_id$$,
  'another professional cannot change them');
reset role;

select * from finish();
rollback;
