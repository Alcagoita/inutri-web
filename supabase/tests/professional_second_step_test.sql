-- INU-6: the professional side needs the login's second step (aal2), done less than 7 days ago.
-- Made-up data only. Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt');
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt');
insert into public.patients (id, professional_id, auth_user_id, name, email, on_glp1, status) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-0000000000c1', 'Ana Martins', 'ana.m@exemplo.pt', false, 'active');
insert into public.clinical_records (patient_id, profession) values ('10000000-0000-0000-0000-000000000001', 'Profissão inventada');
insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status) values
  ('10000000-0000-0000-0000-000000000001', '2026-11-01', 'weight', 82.4, 'kg', 'professional', 'confirmed');

-- Sets this transaction's signed-in user: aal and how many days ago the TOTP step was done (null = never).
create function pg_temp.sign_in(p_sub text, p_aal text, p_totp_days_ago int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_totp_days_ago is null
                then json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(
                  json_build_object('method', 'totp', 'timestamp', extract(epoch from now() - make_interval(days => p_totp_days_ago))::bigint),
                  json_build_object('method', 'password', 'timestamp', extract(epoch from now() - make_interval(days => p_totp_days_ago))::bigint))
           end)::text, true);
$$;

-- ---------------------------------------------------------------------------
-- Password only (aal1): nothing of the professional side
-- ---------------------------------------------------------------------------
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000a1', 'aal1', null);
set local role authenticated;
select ok(public.is_professional_account(), 'after the password, the website can tell the account is a professional');
select is_empty($$select * from public.professionals$$, 'aal1: own professional row hidden');
select is_empty($$select * from public.patients$$, 'aal1: patients hidden');
select is_empty($$select * from public.clinical_records$$, 'aal1: clinical record hidden');
select is_empty($$select * from public.measurements$$, 'aal1: measurements hidden');
select throws_ok(
  $$insert into public.foods (name, section, kcal, protein_g, carbs_g, fat_g, fibre_g) values ('Teste', 'outros', 1, 0, 0, 0, 0)$$,
  '42501', null, 'aal1: cannot write foods');
reset role;

-- ---------------------------------------------------------------------------
-- Second step done 8 days ago: the 7-day session is over
-- ---------------------------------------------------------------------------
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000a1', 'aal2', 8);
set local role authenticated;
select is_empty($$select * from public.patients$$, 'second step older than 7 days: patients hidden');
select is_empty($$select * from public.clinical_records$$, 'second step older than 7 days: clinical record hidden');
reset role;

-- ---------------------------------------------------------------------------
-- Second step done 6 days ago: full professional access
-- ---------------------------------------------------------------------------
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000a1', 'aal2', 6);
set local role authenticated;
select results_eq($$select name from public.professionals$$, array['Prof A'], 'aal2: own professional row');
select results_eq($$select name from public.patients$$, array['Ana Martins'], 'aal2: her patients');
select results_eq($$select count(*)::int from public.clinical_records$$, array[1], 'aal2: clinical record');
select lives_ok(
  $$insert into public.foods (name, section, kcal, protein_g, carbs_g, fat_g, fibre_g) values ('Teste', 'outros', 1, 0, 0, 0, 0)$$,
  'aal2: writes foods');
reset role;

-- ---------------------------------------------------------------------------
-- Patients (the app) keep their access without a second step
-- ---------------------------------------------------------------------------
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c1', 'aal1', null);
set local role authenticated;
select ok(not public.is_professional_account(), 'a patient is not a professional account');
select results_eq($$select count(*)::int from public.measurements$$, array[1], 'patient reads her own measurements at aal1');
reset role;

select * from finish();
rollback;
