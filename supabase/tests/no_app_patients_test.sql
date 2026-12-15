-- INU-50: patients without the app, optional email, first consult date. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'filipa.n@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'gil.t@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt');

-- aal2 with a TOTP step is the professional with the login's second step (INU-6); aal1 is a patient in the app.
create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- New patient: no app, no email, first consult today
-- ---------------------------------------------------------------------------
insert into public.patients (id, professional_id, name) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes');
select is((select status::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'no_app',
          'a new patient starts without the app');
select is((select email from public.patients where id = '10000000-0000-0000-0000-000000000001'), null,
          'email is optional without the app');
select is((select first_consult_date from public.patients where id = '10000000-0000-0000-0000-000000000001'), current_date,
          'first consult date is today by default');
select throws_ok(
  $$update public.patients set first_consult_date = null where id = '10000000-0000-0000-0000-000000000001'$$,
  '23502', null, 'first consult date is required');

-- ---------------------------------------------------------------------------
-- Rules of the status
-- ---------------------------------------------------------------------------
select throws_ok(
  $$update public.patients set status = 'invited', invited_at = now() where id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a patient without email cannot be invited');
select throws_ok(
  $$insert into public.patients (professional_id, name, status) values ('00000000-0000-0000-0000-0000000000a1', 'Sem Email', 'active')$$,
  '23514', null, 'a patient without email cannot be active');
select throws_ok(
  $$update public.patients set auth_user_id = '00000000-0000-0000-0000-0000000000c2' where id = '10000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a no_app patient cannot have an account');
select lives_ok(
  $$update public.patients set email = 'eva.l@exemplo.pt', status = 'invited', invited_at = now()
    where id = '10000000-0000-0000-0000-000000000001'$$,
  'with an email she can be invited');
update public.patients set status = 'no_app', invited_at = null where id = '10000000-0000-0000-0000-000000000001';

-- A no_app patient whose email matches a verified account
insert into public.patients (id, professional_id, name, email) values
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Filipa Nunes', 'filipa.n@exemplo.pt');

-- ---------------------------------------------------------------------------
-- The professional reads and writes everything of a no_app patient
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
set local role authenticated;
select is((select count(*)::int from public.patients where status = 'no_app'), 2, 'professional reads her no_app patients');
select lives_ok(
  $$insert into public.clinical_records (patient_id, profession) values ('10000000-0000-0000-0000-000000000002', 'Profissão inventada')$$,
  'professional writes the clinical record of a no_app patient');
select lives_ok(
  $$insert into public.measurements (patient_id, measured_on, kind, value, unit, recorded_by, status)
    values ('10000000-0000-0000-0000-000000000002', current_date, 'weight', 74.3, 'kg', 'professional', 'confirmed')$$,
  'professional records measurements of a no_app patient');
select lives_ok(
  $$insert into public.plans (patient_id, start_date, end_date) values ('10000000-0000-0000-0000-000000000002', current_date, current_date + 27)$$,
  'professional creates a plan for a no_app patient');
select lives_ok(
  $$update public.patients set first_consult_date = current_date - 14 where id = '10000000-0000-0000-0000-000000000002'$$,
  'professional corrects the first consult date');
reset role;

-- ---------------------------------------------------------------------------
-- The app: a no_app patient is never claimed, and sees nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
set local role authenticated;
select is(public.start_patient_session(), 'none', 'a no_app patient is not activated, even with a matching email');
select is((select count(*)::int from public.measurements), 0, 'her account sees none of her data');
reset role;
select is((select status::text || coalesce(auth_user_id::text, '') from public.patients where id = '10000000-0000-0000-0000-000000000002'),
          'no_app', 'she stays no_app and unlinked');

select * from finish();
rollback;
