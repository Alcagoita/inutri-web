-- INU-67: the patient's physical activity level. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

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

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

select is((select activity_level from public.patients where id = '10000000-0000-0000-0000-000000000001'), null,
          'the level is empty until the professional sets it');
select throws_ok(
  $$update public.patients set activity_level = 'very_intense' where id = '10000000-0000-0000-0000-000000000001'$$,
  '22P02', null, 'a value outside the list is refused');

-- Professional A, with the second step
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
update public.patients set activity_level = 'sedentary' where id = '10000000-0000-0000-0000-000000000001';
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'sedentary',
          'professional sets the level of a patient without the app');
update public.patients set activity_level = 'moderate' where id = '10000000-0000-0000-0000-000000000001';
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'moderate',
          'and changes it');
update public.patients set activity_level = 'intense' where id = '10000000-0000-0000-0000-000000000002';
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000002'), 'intense',
          'professional sets the level of an active patient');
update public.patients set activity_level = null where id = '10000000-0000-0000-0000-000000000002';
select is((select activity_level from public.patients where id = '10000000-0000-0000-0000-000000000002'), null,
          'and can leave it to be set later');
update public.patients set activity_level = 'moderate' where id = '10000000-0000-0000-0000-000000000002';

-- Without the second step, or another professional: nothing changes
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
update public.patients set activity_level = 'intense' where id = '10000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
update public.patients set activity_level = 'intense' where id = '10000000-0000-0000-0000-000000000001';
reset role;
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'moderate',
          'without the second step, or as another professional, the level does not change');

-- The patient in the app
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select is((select activity_level::text from public.patients), 'moderate', 'the patient reads her own level');
select is((select count(*)::int from public.patients), 1, 'and only her own row');
update public.patients set activity_level = 'sedentary' where id = '10000000-0000-0000-0000-000000000002';
reset role;
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000002'), 'moderate',
          'the patient cannot change her level');
select is((select activity_level::text from public.patients where id = '10000000-0000-0000-0000-000000000001'), 'moderate',
          'nor anyone else''s');

select * from finish();
rollback;
