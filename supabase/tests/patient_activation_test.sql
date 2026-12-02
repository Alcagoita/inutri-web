-- INU-15: start_patient_session() activates an invited patient and reports the account state.
-- Made-up data only. Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'Bruno.C@Exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c3', 'carla.s@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c4', 'dora.f@exemplo.pt', null),
  ('00000000-0000-0000-0000-0000000000c5', 'eva.r@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt');
insert into public.patients (id, professional_id, auth_user_id, name, email, status) values
  -- invited, not yet linked
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', null, 'Ana Martins', 'ana.m@exemplo.pt', 'invited'),
  -- invited, linked at invite time
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c2', 'Bruno Costa', 'bruno.c@exemplo.pt', 'invited'),
  -- deactivated
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c3', 'Carla Sousa', 'carla.s@exemplo.pt', 'deactivated'),
  -- invited, but the auth user never proved the email
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', null, 'Dora Fonseca', 'dora.f@exemplo.pt', 'invited');

create function pg_temp.sign_in(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;

-- Invited, unlinked: becomes active and linked
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(public.start_patient_session(), 'active', 'invited patient with a verified email is active');
reset role;
select is((select status::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'active', 'status moved to active');
select is((select auth_user_id from public.patients where id = '10000000-0000-0000-0000-000000000001'),
          '00000000-0000-0000-0000-0000000000c1'::uuid, 'linked to the auth user');
select isnt((select activated_at from public.patients where id = '10000000-0000-0000-0000-000000000001'), null, 'activated_at recorded');

-- Calling again keeps the first activation date
update public.patients set activated_at = '2026-11-01' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(public.start_patient_session(), 'active', 'active patient signing in again is active');
reset role;
select is((select activated_at::date from public.patients where id = '10000000-0000-0000-0000-000000000001'),
          '2026-11-01'::date, 'a later sign-in keeps the first activation date');

-- Invited, linked at invite time (email case differs): becomes active
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select is(public.start_patient_session(), 'active', 'invited patient linked at invite time is active');
reset role;
select is((select status::text from public.patients where id = '10000000-0000-0000-0000-000000000002'), 'active', 'linked invited patient moved to active');

-- Deactivated: stays deactivated
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c3');
set local role authenticated;
select is(public.start_patient_session(), 'deactivated', 'deactivated patient is told so');
reset role;
select is((select status::text from public.patients where id = '10000000-0000-0000-0000-000000000003'), 'deactivated', 'deactivated patient is not reactivated');

-- Email not verified: cannot claim the invite
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c4');
set local role authenticated;
select is(public.start_patient_session(), 'none', 'an unverified email cannot claim an invited patient');
reset role;
select is((select status::text from public.patients where id = '10000000-0000-0000-0000-000000000004'), 'invited', 'unverified invite stays invited');

-- Not a patient: a professional, and an account with no patient row
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select is(public.start_patient_session(), 'none', 'a professional is not a patient');
select pg_temp.sign_in('00000000-0000-0000-0000-0000000000c5');
select is(public.start_patient_session(), 'none', 'an account with no patient row is none');
reset role;

select * from finish();
rollback;
