-- INU-23: access rules and shared rules. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- ---------------------------------------------------------------------------
-- Made-up people: two professionals, one active patient each, one deactivated patient.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000c2', 'bruno.c@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000c3', 'carla.s@exemplo.pt');

insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

insert into public.patients (id, professional_id, auth_user_id, name, email, on_glp1, status) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 'Ana Martins', 'ana.m@exemplo.pt', true, 'active'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', 'Bruno Costa', 'bruno.c@exemplo.pt', false, 'active'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c3', 'Carla Sousa', 'carla.s@exemplo.pt', false, 'deactivated');

insert into public.clinical_records (patient_id, profession) values
  ('10000000-0000-0000-0000-000000000001', 'Profissão inventada');
insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status) values
  ('10000000-0000-0000-0000-000000000001', '2026-11-01', 'weight', 82.4, 'kg', 'professional', 'confirmed'),
  ('10000000-0000-0000-0000-000000000002', '2026-11-01', 'weight', 95.0, 'kg', 'professional', 'confirmed'),
  ('10000000-0000-0000-0000-000000000003', '2026-11-01', 'weight', 70.0, 'kg', 'professional', 'confirmed');

insert into public.foods (id, name, section, kcal, protein_g, carbs_g, fat_g, fibre_g) values
  ('20000000-0000-0000-0000-000000000001', 'Iogurte natural (inventado)', 'laticinios', 60, 4, 5, 2.5, 0),
  ('20000000-0000-0000-0000-000000000002', 'Aveia (inventado)', 'cereais', 380, 13, 60, 7, 10);

insert into public.plans (id, patient_id, start_date, end_date) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-11-01', '2026-11-30');
insert into public.plan_versions (id, plan_id, version, status, published_at) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1, 'published', now()),
  ('31000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 2, 'draft', null);
insert into public.plan_meals (id, plan_version_id, name, position) values
  ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Pequeno-almoço', 1);
insert into public.plan_items (plan_meal_id, food_id, grams) values
  ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 125),
  ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 40);

-- A week whose feedback is open today (INU-55): first consult 10 days ago, week from day 1 to day 7 after it.
update public.patients set first_consult_date = (now() at time zone 'Europe/Lisbon')::date - 10
  where id = '10000000-0000-0000-0000-000000000001';
insert into public.feedback (id, patient_id, week_start, week_end, on_glp1, answers) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   (now() at time zone 'Europe/Lisbon')::date - 9, (now() at time zone 'Europe/Lisbon')::date - 3, true, '{"agua_dias": 5}');

-- ---------------------------------------------------------------------------
-- Shared rules (no role switch needed)
-- ---------------------------------------------------------------------------
-- 125 g yoghurt (75 kcal, 5 g protein) + 40 g oats (152 kcal, 5.2 g protein) = 227 kcal, 10.2 g protein.
select is((select kcal from public.plan_version_totals
           where plan_version_id = '31000000-0000-0000-0000-000000000001' and plan_meal_id is null),
          227.0::numeric, 'day total kcal adds up the foods');
select is((select protein_g from public.plan_version_totals
           where plan_version_id = '31000000-0000-0000-0000-000000000001' and plan_meal_id is null),
          10.2::numeric, 'day total protein adds up the foods');
select is(public.feedback_state('adesao_dias', '5'), 'correu_bem', '5 days is "correu bem"');
select is(public.feedback_state('adesao_dias', '3'), 'a_construir', '3 days is "a construir"');
select is(public.feedback_state('adesao_dias', '2'), 'ficou_para_a_proxima', '2 days is "ficou para a próxima"');
select is(public.feedback_state('fora_plano_dias', '1'), 'correu_bem', 'eating outside the plan is reversed');
select is(public.feedback_state('sono', 'razoavel'), 'a_construir', 'three options: middle');
select is(public.feedback_state('dificuldade', 'texto'), null, 'free text has no state');
select throws_ok(
  $$insert into public.plans (patient_id, start_date, end_date)
    values ('10000000-0000-0000-0000-000000000001', '2026-11-20', '2026-12-20')$$,
  '23P01', null, 'plans of one patient never overlap');

-- ---------------------------------------------------------------------------
-- Signed out: nothing
-- ---------------------------------------------------------------------------
set local role anon;
select throws_ok($$select * from public.patients$$, '42501', null, 'signed out cannot read patients');
reset role;

-- ---------------------------------------------------------------------------
-- Patient Ana
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated"}';

select results_eq($$select name from public.patients$$, array['Ana Martins'], 'patient sees only herself');
select is_empty($$select * from public.clinical_records$$, 'patient never reads the clinical record, not even hers');
select results_eq($$select count(*)::int from public.measurements$$, array[1], 'patient reads only her measurements');
select results_eq($$select version from public.plan_versions$$, array[1], 'patient sees only the published version');
select lives_ok(
  $$insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status)
    values ('10000000-0000-0000-0000-000000000001', '2026-11-10', 'weight', 81.9, 'kg', 'patient', 'pending')$$,
  'patient adds a pending measurement');
select throws_ok(
  $$insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status)
    values ('10000000-0000-0000-0000-000000000001', '2026-11-11', 'weight', 81.0, 'kg', 'patient', 'confirmed')$$,
  '42501', null, 'patient cannot add a confirmed measurement');
select throws_ok(
  $$insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status)
    values ('10000000-0000-0000-0000-000000000002', '2026-11-11', 'weight', 90.0, 'kg', 'patient', 'pending')$$,
  '42501', null, 'patient cannot add measurements for someone else');
select throws_ok(
  $$update public.feedback set reply = 'resposta' where id = '40000000-0000-0000-0000-000000000001'$$,
  'P0001', null, 'patient cannot write the professional''s reply');
select is_empty(
  $$update public.plans set end_date = '2026-12-31' returning id$$,
  'patient cannot change a plan');
reset role;

-- ---------------------------------------------------------------------------
-- Deactivated patient Carla
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000c3", "role": "authenticated"}';
select is_empty($$select * from public.measurements$$, 'deactivated patient reads nothing');
reset role;

-- ---------------------------------------------------------------------------
-- Professional A, with the login's second step done (INU-6; see professional_second_step_test.sql)
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object(
  'sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
)::text, true);
select results_eq($$select name from public.patients order by name$$,
                  array['Ana Martins', 'Carla Sousa'], 'professional sees only her own patients');
select results_eq($$select count(*)::int from public.clinical_records$$, array[1], 'professional reads her patient''s clinical record');
select results_eq($$select count(*)::int from public.plan_versions$$, array[2], 'professional sees drafts and published versions');
select lives_ok(
  $$update public.feedback set reply = 'Boa semana!', replied_at = now() where id = '40000000-0000-0000-0000-000000000001'$$,
  'professional replies to a feedback');
reset role;

select * from finish();
rollback;
