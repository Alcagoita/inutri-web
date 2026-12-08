-- INU-90: goals set at each consult (INU-89). Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'rita.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

-- Eva: no app, no email. Joana and Rita: in the app.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Rita Matos', 'rita.m@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c2', now());

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- The professional creates and reads goals, with or without the app
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');

select lives_ok(
  $$insert into public.consult_goals (id, patient_id, consult_date, text, position) values
      ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', current_date - 14, 'Comer devagar', 1),
      ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', current_date - 14, 'Beber água ao acordar', 2)$$,
  'the professional creates goals for a patient without the app');
select lives_ok(
  $$insert into public.consult_goals (id, patient_id, consult_date, text, position) values
      ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', current_date - 14, 'Caminhar 20 minutos', 1)$$,
  'and for an active patient');
select lives_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position) values
      ('10000000-0000-0000-0000-000000000003', current_date - 7, 'Jantar sem ecrãs', 1)$$,
  'and for another active patient');
select is((select count(*)::int from public.consult_goals), 4, 'she reads the goals of her patients');
select is((select review from public.consult_goals where id = '20000000-0000-0000-0000-000000000001'), null,
          'a new goal has no review yet');

-- ---------------------------------------------------------------------------
-- She reviews the goals at the next consult
-- ---------------------------------------------------------------------------
update public.consult_goals set review = 'went_well', reviewed_on = current_date
  where id = '20000000-0000-0000-0000-000000000001';
update public.consult_goals set review = 'building', reviewed_on = current_date
  where id = '20000000-0000-0000-0000-000000000002';
update public.consult_goals set review = 'next_time', reviewed_on = current_date
  where id = '20000000-0000-0000-0000-000000000003';
select is((select review::text from public.consult_goals where id = '20000000-0000-0000-0000-000000000001'), 'went_well',
          'she reviews a goal of a patient without the app as Correu bem');
select is((select review::text from public.consult_goals where id = '20000000-0000-0000-0000-000000000002'), 'building',
          'as A construir');
select is((select review::text from public.consult_goals where id = '20000000-0000-0000-0000-000000000003'), 'next_time',
          'and a goal of an active patient as Ficou para a próxima');

-- Keeping a reviewed goal for the new consult adds a new row; the earlier consult stays as it was.
insert into public.consult_goals (patient_id, consult_date, text, position)
  values ('10000000-0000-0000-0000-000000000001', current_date, 'Beber água ao acordar', 1);
select is((select count(*)::int from public.consult_goals where patient_id = '10000000-0000-0000-0000-000000000001'), 3,
          'keeping a goal adds a row for the new consult');
select is((select review::text from public.consult_goals where id = '20000000-0000-0000-0000-000000000002'), 'building',
          'and the earlier consult keeps its review');

update public.consult_goals set position = 3 where id = '20000000-0000-0000-0000-000000000002';
select is((select position from public.consult_goals where id = '20000000-0000-0000-0000-000000000002'), 3,
          'she reorders a goal');

-- ---------------------------------------------------------------------------
-- Values outside the rules are refused
-- ---------------------------------------------------------------------------
select throws_ok(
  $$update public.consult_goals set review = 'failed', reviewed_on = current_date
      where id = '20000000-0000-0000-0000-000000000003'$$,
  '22P02', null, 'a review value outside the list is refused');
select throws_ok(
  $$update public.consult_goals set review = null where id = '20000000-0000-0000-0000-000000000003'$$,
  '23514', null, 'a review date without a review is refused');
select throws_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position, review)
      values ('10000000-0000-0000-0000-000000000001', current_date, 'Dormir 7 horas', 2, 'went_well')$$,
  '23514', null, 'a review without a review date is refused');
select throws_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position)
      values ('10000000-0000-0000-0000-000000000001', current_date, '   ', 2)$$,
  '23514', null, 'an empty goal is refused');

-- ---------------------------------------------------------------------------
-- Without the second step the professional writes nothing; another professional sees nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is_empty($$select * from public.consult_goals$$, 'without the second step she reads nothing');
select throws_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position)
      values ('10000000-0000-0000-0000-000000000001', current_date, 'Comer fruta', 2)$$,
  '42501', null, 'creates nothing');
select is_empty(
  $$update public.consult_goals set review = 'went_well', reviewed_on = current_date returning id$$,
  'reviews nothing');
select is_empty($$delete from public.consult_goals returning id$$, 'and deletes nothing');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is_empty($$select * from public.consult_goals$$, 'another professional reads nothing');
select throws_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position)
      values ('10000000-0000-0000-0000-000000000001', current_date, 'Comer fruta', 2)$$,
  '42501', null, 'and writes nothing');

-- ---------------------------------------------------------------------------
-- The patient reads her own goals, never writes them, never reads another's
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select results_eq(
  $$select text, review::text, reviewed_on from public.consult_goals order by consult_date, position$$,
  $$values ('Caminhar 20 minutos'::text, 'next_time'::text, current_date)$$,
  'the patient reads her own goals and their review');
select throws_ok(
  $$insert into public.consult_goals (patient_id, consult_date, text, position)
      values ('10000000-0000-0000-0000-000000000002', current_date, 'Comer fruta', 2)$$,
  '42501', null, 'she does not create a goal');
select is_empty(
  $$update public.consult_goals set review = 'went_well' returning id$$,
  'she does not change a review');
select is_empty($$delete from public.consult_goals returning id$$, 'she does not delete a goal');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select results_eq(
  $$select text from public.consult_goals$$,
  $$values ('Jantar sem ecrãs'::text)$$,
  'another patient reads only her own goals');

reset role;
select is((select review::text from public.consult_goals where id = '20000000-0000-0000-0000-000000000003'), 'next_time',
          'the patient''s attempt left the review as it was');

-- ---------------------------------------------------------------------------
-- The professional deletes a goal
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select isnt_empty(
  $$delete from public.consult_goals where id = '20000000-0000-0000-0000-000000000001' returning id$$,
  'the professional deletes a goal');
reset role;
select is((select count(*)::int from public.consult_goals), 4, 'and the other goals stay');

select * from finish();
rollback;
