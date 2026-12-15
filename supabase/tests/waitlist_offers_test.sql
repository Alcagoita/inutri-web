-- INU-97: offering the times that open to everyone on the waiting list at once, and by hand. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'rita.m@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c3', 'sara.p@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c4', 'lia.t@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
-- Joana, Rita and Sara are on the list; Lia has the appointment that is cancelled.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Rita Matos', 'rita.m@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c2', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Sara Pinto', 'sara.p@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c3', now()),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', 'Lia Torres', 'lia.t@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c4', now());

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;
-- A Lisbon day and hour, p_days from today.
create function pg_temp.at(p_days int, p_time text) returns timestamptz language sql stable as $$
  select ((current_date + p_days) + p_time::time) at time zone 'Europe/Lisbon';
$$;
-- The rows whose email is queued, as the ids of the waiting-list rows.
create function pg_temp.queued() returns text language sql stable security definer as $$
  select coalesce(string_agg(convert_from(body, 'UTF8')::jsonb ->> 'waitlistId', ',' order by id), '')
  from net.http_request_queue;
$$;
-- One row of the list: the status and the offered time.
create function pg_temp.entry(p_n int) returns text language sql stable security definer as $$
  select status || coalesce(' ' || to_char(offered_starts_at at time zone 'Europe/Lisbon', 'HH24:MI'), '')
  from public.waitlist where id = ('70000000-0000-0000-0000-00000000000' || p_n)::uuid;
$$;

insert into public.consult_types (id, professional_id, name, duration_minutes, price_eur) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Primeira consulta', 60, 50),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Seguimento', 30, 35);
insert into public.locations (id, professional_id, kind, name, address) values
  ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'in_person', 'Consultório Lisboa',
   'Rua Inventada 1, Lisboa');
-- Day 7, 09:00–10:00, fully booked by Lia: nothing is free.
insert into public.availability (id, professional_id, location_id, on_date, starts_at, ends_at) values
  ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
   '40000000-0000-0000-0000-000000000001', current_date + 7, '09:00', '10:00');
insert into public.availability_consult_types (availability_id, consult_type_id) values
  ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001'),
  ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002');
insert into public.appointments (id, professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin) values
  ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000004',
   '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'confirmed', 'professional');
-- Joana's date is before that day; Rita and Sara are after it.
insert into public.waitlist (id, patient_id, consult_type_id, until_date, created_at) values
  ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
   current_date + 7, now() - interval '3 days'),
  ('70000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
   current_date + 14, now() - interval '2 days'),
  ('70000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001',
   current_date + 14, now() - interval '1 day');

-- ---------------------------------------------------------------------------
-- A cancellation, without the email set up: the offer is made all the same
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$update public.appointments set status = 'cancelled' where id = '60000000-0000-0000-0000-000000000001'$$,
  'she cancels an appointment');
select is(pg_temp.entry(1), 'waiting', 'the first on the list wants an earlier date: not offered');
select is(pg_temp.entry(2), 'offered 09:00', 'the time is offered to the first one it fits');
select is(pg_temp.entry(3), 'offered 09:00', 'and at the same time to the next one: everyone it fits is told');
select ok((select offered_at is not null from public.waitlist where id = '70000000-0000-0000-0000-000000000002'),
  'the offer is dated');

-- The email, from now on (the queue is only sent when a transaction commits; this one never does).
reset role;
select is((select count(*)::int from net.http_request_queue), 0, 'no email is queued without the address and the secret');
select vault.create_secret('https://exemplo.invalid/functions/v1/waitlist-offer-email', 'waitlist_email_url');
select vault.create_secret('segredo-inventado', 'waitlist_email_secret');

-- ---------------------------------------------------------------------------
-- Leaving the list
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000002', pg_temp.at(7, '09:00'))$$,
  '42501', null, 'a patient offers nothing, not even to herself');
select throws_ok(
  $$select public.waitlist_offer('00000000-0000-0000-0000-0000000000a1', now(), now() + interval '10 days')$$,
  '42501', null, 'nor runs the offers');
select lives_ok(
  $$update public.waitlist set status = 'left' where id = '70000000-0000-0000-0000-000000000002'$$,
  'she lets the time go and leaves the list');
select is(pg_temp.entry(3), 'offered 09:00', 'the others already had the offer: it stays');
select is_empty($$select id from public.waitlist where patient_id <> '10000000-0000-0000-0000-000000000002'$$,
  'and she sees nothing of the others');

reset role;
select is(pg_temp.queued(), '', 'leaving queues no email');

-- ---------------------------------------------------------------------------
-- Requesting the time, and the professional's decision
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c3', 'aal1');
select lives_ok(
  $$insert into public.appointments (id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'requested', 'app')$$,
  'she requests the offered time');
select is(pg_temp.entry(3), 'booked 09:00', 'she is off the list');
select is((select status::text from public.appointments where id = '60000000-0000-0000-0000-000000000002'), 'requested',
  'and the request still waits for approval');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
-- Joana now accepts a later date, so she would fit the same time.
update public.waitlist set until_date = current_date + 14 where id = '70000000-0000-0000-0000-000000000001';
select lives_ok(
  $$update public.appointments set status = 'declined' where id = '60000000-0000-0000-0000-000000000002'$$,
  'the professional declines the request');
select is(pg_temp.entry(3), 'waiting', 'she is back on the list');
select is(pg_temp.entry(1), 'offered 09:00', 'a declined request opens the time again for the others it fits');
select is(pg_temp.queued(), '70000000-0000-0000-0000-000000000001', 'one email is queued, with the id of the row only');

-- ---------------------------------------------------------------------------
-- A new period: everyone waiting is offered the earliest time that fits
-- ---------------------------------------------------------------------------
select lives_ok(
  $$insert into public.availability (id, professional_id, location_id, on_date, starts_at, ends_at)
      values ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1',
              '40000000-0000-0000-0000-000000000001', current_date + 8, '14:00', '16:00')$$,
  'she opens a period');
select is(pg_temp.entry(1) || ', ' || pg_temp.entry(3), 'offered 09:00, waiting', 'without consult types it takes no requests yet');
select lives_ok(
  $$insert into public.availability_consult_types (availability_id, consult_type_id)
      values ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001'),
             ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002')$$,
  'with its consult types');
select is(pg_temp.entry(1), 'offered 09:00', 'a patient with an offer open keeps it when another time opens');
select is(pg_temp.entry(3), 'offered 14:00', 'the other is offered the first time of the new period, not an older free one');

-- Someone else takes an offered time: first to ask.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c4', 'aal1');
select lives_ok(
  $$insert into public.appointments (id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(8, '14:00'), 'requested', 'app')$$,
  'an offer holds nothing: another patient requests the time');
select is(pg_temp.entry(3), 'waiting', 'the one it was offered to is waiting again');

-- The other patient gives it up: offered again.
select lives_ok(
  $$update public.appointments set status = 'cancelled' where id = '60000000-0000-0000-0000-000000000003'$$,
  'the other patient cancels her request');
select is(pg_temp.entry(3), 'offered 14:00', 'the time opened again: she is offered it again');

-- Moving an appointment opens its old time; closing the period takes the offers away.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$delete from public.availability where id = '50000000-0000-0000-0000-000000000002'$$, 'she closes the period');
select is(pg_temp.entry(1) || ', ' || pg_temp.entry(3), 'offered 09:00, waiting', 'its offer is gone, the other stays');

select lives_ok(
  $$insert into public.appointments (id, professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000004',
              '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'confirmed', 'professional')$$,
  'she books the free time for someone');
select is(pg_temp.entry(1), 'waiting', 'the time was taken: the offer goes back to waiting');
select lives_ok(
  $$update public.appointments set starts_at = pg_temp.at(20, '09:00'), ends_at = pg_temp.at(20, '10:00')
      where id = '60000000-0000-0000-0000-000000000004'$$,
  'and moves it to another day');
select is(pg_temp.entry(1) || ', ' || pg_temp.entry(3), 'offered 09:00, waiting', 'the old time is offered again, but not to the patient whose request for it was declined');

-- ---------------------------------------------------------------------------
-- Offering by hand
-- ---------------------------------------------------------------------------
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000003', pg_temp.at(7, '11:00'))$$,
  'PT409', null, 'only a free time');
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000002', pg_temp.at(7, '09:00'))$$,
  'PT404', null, 'only to someone still on the list');
select is(
  public.offer_waitlist_time('70000000-0000-0000-0000-000000000003', pg_temp.at(7, '09:00')), true,
  'she offers a free time to anyone on the list, and the email is queued');
select is(pg_temp.entry(3), 'offered 09:00', 'the offer is made');
select is(pg_temp.entry(1), 'offered 09:00', 'the first one keeps hers: whoever asks first gets it');
select lives_ok(
  $$update public.waitlist set until_date = current_date + 7 where id = '70000000-0000-0000-0000-000000000003'$$,
  'her date changes');
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000003', pg_temp.at(7, '09:00'))$$,
  'PT409', null, 'a time past her date is refused');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000003', pg_temp.at(7, '09:00'))$$,
  '42501', null, 'another professional offers nothing on this list');

-- ---------------------------------------------------------------------------
-- Booked by hand, and no login
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$insert into public.appointments (professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(5, '18:00'), 'confirmed', 'professional')$$,
  'she books an earlier consult by hand for the first one');
select is(pg_temp.entry(1), 'booked 09:00', 'who is off the list');

reset role;
set local role anon;
select throws_ok(
  $$select public.offer_waitlist_time('70000000-0000-0000-0000-000000000003', now())$$,
  '42501', null, 'signed out: no offers');

select * from finish();
rollback;
