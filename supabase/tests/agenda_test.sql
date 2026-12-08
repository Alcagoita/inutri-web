-- INU-94: agenda, open periods, appointments, waiting list and public requests (INU-93). Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(90);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'rita.m@exemplo.pt', now());
insert into public.professionals (id, name, email, booking_slug) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt', 'prof-a'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt', null);

-- Eva: no app. Joana and Rita: in the app.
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

-- A Lisbon day and hour, p_days from today.
create function pg_temp.at(p_days int, p_time text) returns timestamptz language sql stable as $$
  select ((current_date + p_days) + p_time::time) at time zone 'Europe/Lisbon';
$$;

-- ---------------------------------------------------------------------------
-- The professional sets up her agenda
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');

select lives_ok(
  $$insert into public.consult_types (id, professional_id, name, duration_minutes, price_eur, active) values
      ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Primeira consulta', 60, 50, true),
      ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Seguimento', 30, 35, true),
      ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Antiga', 45, null, false)$$,
  'the professional creates consult types');
select throws_ok(
  $$insert into public.consult_types (professional_id, name, duration_minutes)
      values ('00000000-0000-0000-0000-0000000000a1', 'Sem duração', 0)$$,
  '23514', null, 'a type without a duration is refused');
select lives_ok(
  $$insert into public.locations (id, professional_id, kind, name, address, meeting_url) values
      ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'in_person', 'Consultório Lisboa',
       'Rua Inventada 1, Lisboa', null),
      ('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'online', 'Online', null,
       'https://video.exemplo.pt/sala-a')$$,
  'she creates an office and an online location with her own link');
select throws_ok(
  $$insert into public.locations (professional_id, kind, name, meeting_url)
      values ('00000000-0000-0000-0000-0000000000a1', 'online', 'Online 2', 'http://video.exemplo.pt/sala')$$,
  '23514', null, 'an online link must be https');
select throws_ok(
  $$insert into public.locations (professional_id, kind, name)
      values ('00000000-0000-0000-0000-0000000000a1', 'in_person', 'Sem morada')$$,
  '23514', null, 'an office needs an address');

-- One day, a week from now, 09:00–11:00 at the office; every week (same weekday) 14:00–16:00 online.
select lives_ok(
  $$insert into public.availability (id, professional_id, location_id, on_date, starts_at, ends_at)
      values ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
              '40000000-0000-0000-0000-000000000001', current_date + 7, '09:00', '11:00')$$,
  'she opens a period on one day');
select lives_ok(
  $$insert into public.availability (id, professional_id, location_id, weekday, valid_from, starts_at, ends_at)
      values ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1',
              '40000000-0000-0000-0000-000000000002', extract(isodow from current_date + 14)::int - 1, current_date,
              '14:00', '16:00')$$,
  'and a period every week');
select lives_ok(
  $$insert into public.availability_consult_types (availability_id, consult_type_id) values
      ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001'),
      ('50000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002'),
      ('50000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001')$$,
  'and chooses the consult types each period accepts');
select throws_ok(
  $$insert into public.availability (professional_id, location_id, on_date, weekday, valid_from, starts_at, ends_at)
      values ('00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000001', current_date + 7, 1,
              current_date, '09:00', '10:00')$$,
  '23514', null, 'a period with both a day and a weekday is refused');
select throws_ok(
  $$insert into public.availability (professional_id, location_id, starts_at, ends_at)
      values ('00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000001', '09:00', '10:00')$$,
  '23514', null, 'a period with neither is refused');
select throws_ok(
  $$insert into public.availability (professional_id, location_id, on_date, starts_at, ends_at)
      values ('00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000001', current_date + 7,
              '11:00', '10:00')$$,
  '23514', null, 'a period that ends before it starts is refused');

-- ---------------------------------------------------------------------------
-- Free times, and booking by hand
-- ---------------------------------------------------------------------------
select results_eq(
  $$select starts_at, ends_at, location_kind::text, location_name from public.free_slots(
      '00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001', pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  $$values (pg_temp.at(7, '09:00'), pg_temp.at(7, '10:00'), 'in_person'::text, 'Consultório Lisboa'::text),
           (pg_temp.at(7, '10:00'), pg_temp.at(7, '11:00'), 'in_person'::text, 'Consultório Lisboa'::text)$$,
  'free times are the period cut by the type''s duration');
select is(
  (select count(*)::int from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000002',
                                               pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))),
  4, 'a shorter type gives more free times');
select is(
  (select count(*)::int from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000003',
                                               pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))),
  0, 'an inactive type has no free times');
select is(
  (select count(*)::int from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001',
                                               pg_temp.at(14, '00:00'), pg_temp.at(15, '00:00'))),
  2, 'a weekly period gives free times every week');

select lives_ok(
  $$insert into public.appointments (id, professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1',
              '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'confirmed', 'professional')$$,
  'she books by hand for a patient without the app');
select results_eq(
  $$select ends_at, price_eur from public.appointments where id = '60000000-0000-0000-0000-000000000001'$$,
  $$values (pg_temp.at(7, '10:00'), 50.00::numeric)$$,
  'the end follows the type''s duration and the price is copied from the type');
select is(
  (select count(*)::int from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001',
                                               pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))),
  1, 'a booked time is no longer free');
select throws_ok(
  $$insert into public.appointments (professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000002',
              '30000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(7, '09:30'), 'confirmed', 'professional')$$,
  '23P01', null, 'an overlapping appointment is refused');
select throws_ok(
  $$insert into public.appointments (professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000002',
              '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(30, '09:00'), 'requested', 'app')$$,
  '23514', null, 'she books confirmed appointments, never app requests');
select lives_ok(
  $$insert into public.appointments (id, professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1',
              '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(20, '18:00'), 'confirmed', 'professional')$$,
  'she books any time by hand, outside the open periods too');
select is(
  (select next_consult_date from public.patients where id = '10000000-0000-0000-0000-000000000002'),
  current_date + 20, 'the next consult follows the confirmed appointment');

-- ---------------------------------------------------------------------------
-- Another professional, or without the second step: nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is_empty($$select id from public.appointments$$, 'without the second step she reads no appointment');
select is_empty($$select id from public.consult_types$$, 'and no consult type');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is_empty($$select id from public.appointments$$, 'another professional reads no appointment');
select is_empty($$select id from public.locations$$, 'and no location');
select is_empty(
  $$select * from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001',
                                    pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  'and no free time of another professional');
select throws_ok(
  $$insert into public.appointments (professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001',
              '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(30, '09:00'), 'confirmed', 'professional')$$,
  '42501', null, 'and books nothing in her agenda');

-- ---------------------------------------------------------------------------
-- The patient: her own appointments and free times, requests and cancels
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select results_eq(
  $$select name from public.consult_types order by name$$,
  $$values ('Primeira consulta'::text), ('Seguimento'::text)$$,
  'the patient reads the active consult types of her professional');
select results_eq(
  $$select id from public.appointments$$,
  $$values ('60000000-0000-0000-0000-000000000002'::uuid)$$,
  'she reads only her own appointments');
select is_empty($$select id from public.availability$$, 'she reads no open period');
select is_empty($$select id from public.booking_requests$$, 'and no public request');
select results_eq(
  $$select name, meeting_url from public.my_locations()$$,
  $$values ('Consultório Lisboa'::text, null::text), ('Online'::text, null::text)$$,
  'she reads the locations, without the video link while she has no confirmed online appointment');
select results_eq(
  $$select starts_at from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001',
                                            pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  $$values (pg_temp.at(7, '10:00'))$$,
  'she sees the free times only, never who has the others');

select lives_ok(
  $$insert into public.appointments (id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002',
              '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(7, '10:00'), 'requested', 'app')$$,
  'she requests a free time');
select results_eq(
  $$select professional_id, ends_at, price_eur, status::text from public.appointments
      where id = '60000000-0000-0000-0000-000000000003'$$,
  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid, pg_temp.at(7, '11:00'), 50.00::numeric, 'requested'::text)$$,
  'the request takes her professional, the type''s duration and price');
select is_empty(
  $$select * from public.free_slots('00000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-000000000001',
                                    pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  'a requested time is no longer free');
select throws_ok(
  $$insert into public.appointments (patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'requested', 'app')$$,
  '23514', null, 'she cannot request a time that is taken');
select throws_ok(
  $$insert into public.appointments (patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '12:00'), 'requested', 'app')$$,
  '23514', null, 'nor a time outside the open periods');
select throws_ok(
  $$insert into public.appointments (patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000002', pg_temp.at(14, '14:00'), 'confirmed', 'app')$$,
  '42501', null, 'she cannot book a confirmed appointment');
select throws_ok(
  $$insert into public.appointments (patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000002', pg_temp.at(14, '14:00'), 'requested', 'app')$$,
  '42501', null, 'nor request for another patient');

select lives_ok(
  $$update public.appointments set status = 'cancelled' where id = '60000000-0000-0000-0000-000000000003'$$,
  'she cancels her own request');
select is(
  (select cancelled_by::text from public.appointments where id = '60000000-0000-0000-0000-000000000003'),
  'patient', 'the cancellation is hers');
select lives_ok(
  $$insert into public.appointments (id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002',
              '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(7, '10:00'), 'requested', 'app')$$,
  'a cancelled request frees the time, and she requests it again');
select throws_ok(
  $$update public.appointments set status = 'confirmed' where id = '60000000-0000-0000-0000-000000000004'$$,
  '42501', null, 'she cannot confirm her own request');
select throws_ok(
  $$update public.appointments set starts_at = pg_temp.at(7, '09:00') where id = '60000000-0000-0000-0000-000000000004'$$,
  '42501', null, 'nor change its time');
select throws_ok(
  $$update public.appointments set status = 'cancelled' where id = '60000000-0000-0000-0000-000000000002'$$,
  '42501', null, 'nor cancel a confirmed appointment');
select lives_ok(
  $$update public.appointments set patient_seen_at = now() where id = '60000000-0000-0000-0000-000000000002'$$,
  'she marks a notice as seen');

-- Waiting list
select lives_ok(
  $$insert into public.waitlist (id, patient_id, consult_type_id, until_date)
      values ('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002',
              '30000000-0000-0000-0000-000000000002', current_date + 5)$$,
  'she joins the waiting list');
select throws_ok(
  $$insert into public.waitlist (patient_id, consult_type_id, until_date)
      values ('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', current_date + 6)$$,
  '23505', null, 'once per consult type');
select throws_ok(
  $$insert into public.waitlist (patient_id, consult_type_id, until_date)
      values ('10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', current_date + 6)$$,
  '42501', null, 'never for another patient');
select throws_ok(
  $$update public.waitlist set status = 'offered', offered_at = now(), offered_starts_at = pg_temp.at(3, '10:00')
      where id = '70000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'she cannot offer herself a time');

-- She writes nothing else of the agenda.
select throws_ok(
  $$insert into public.availability (professional_id, location_id, on_date, starts_at, ends_at)
      values ('00000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-000000000001', current_date + 8,
              '09:00', '10:00')$$,
  '42501', null, 'she opens no period');
select throws_ok(
  $$insert into public.consult_types (professional_id, name, duration_minutes)
      values ('00000000-0000-0000-0000-0000000000a1', 'Nova', 30)$$,
  '42501', null, 'and creates no consult type');

-- Another patient sees none of it.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select is_empty($$select id from public.appointments$$, 'another patient reads none of her appointments');
select is_empty($$select id from public.waitlist$$, 'nor her waiting list');
select is_empty(
  $$update public.appointments set status = 'cancelled' returning id$$,
  'and cancels nothing of hers');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select lives_ok(
  $$update public.waitlist set status = 'left' where id = '70000000-0000-0000-0000-000000000001'$$,
  'she leaves the waiting list');

-- ---------------------------------------------------------------------------
-- The professional decides
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$update public.appointments set status = 'confirmed' where id = '60000000-0000-0000-0000-000000000004'$$,
  'she confirms a request');
select ok(
  (select decided_at is not null and patient_seen_at is null from public.appointments
   where id = '60000000-0000-0000-0000-000000000004'),
  'the decision is dated and waits to be seen in the app');
select throws_ok(
  $$update public.appointments set status = 'requested' where id = '60000000-0000-0000-0000-000000000004'$$,
  '23514', null, 'a confirmed appointment does not go back to requested');
select lives_ok(
  $$insert into public.appointments (id, professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('60000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a1',
              '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001',
              '40000000-0000-0000-0000-000000000002', pg_temp.at(14, '14:00'), 'confirmed', 'professional')$$,
  'she books an online appointment');
select lives_ok(
  $$update public.appointments set status = 'cancelled', message = 'Tive um imprevisto.'
      where id = '60000000-0000-0000-0000-000000000001'$$,
  'she cancels an appointment');
select is(
  (select cancelled_by::text from public.appointments where id = '60000000-0000-0000-0000-000000000001'),
  'professional', 'the cancellation is hers');
select lives_ok(
  $$insert into public.waitlist (patient_id, consult_type_id, until_date, status, offered_at, offered_starts_at)
      values ('10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000001', current_date + 10,
              'offered', now(), pg_temp.at(7, '09:00'))$$,
  'she offers a time to someone on the waiting list');

reset role;
select is(
  (select next_consult_date from public.patients where id = '10000000-0000-0000-0000-000000000002'),
  current_date + 7, 'the next consult follows the earliest confirmed appointment');

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select results_eq(
  $$select name, meeting_url from public.my_locations()$$,
  $$values ('Consultório Lisboa'::text, null::text), ('Online'::text, 'https://video.exemplo.pt/sala-a'::text)$$,
  'with a confirmed online appointment, she reads the video link');

-- ---------------------------------------------------------------------------
-- Public page: free times only, through the server functions
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select id from public.appointments$$, '42501', null, 'signed out: no appointments table');
select throws_ok($$select id from public.consult_types$$, '42501', null, 'nor any other agenda table');
select results_eq(
  $$select starts_at, location_kind::text, location_name from public.public_free_slots(
      'prof-a', '30000000-0000-0000-0000-000000000001', pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  $$values (pg_temp.at(7, '09:00'), 'in_person'::text, 'Consultório Lisboa'::text)$$,
  'the public page sees the free times only');
select is_empty(
  $$select * from public.public_free_slots('nao-existe', '30000000-0000-0000-0000-000000000001',
                                           pg_temp.at(7, '08:00'), pg_temp.at(7, '12:00'))$$,
  'and nothing for an unknown page');
select throws_ok(
  $$select public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('a', 64), null)$$,
  '42501', null, 'signed out, a request goes only through the server');
select throws_ok($$select public.confirm_public_booking(repeat('x', 40))$$, '42501', null, 'and so does the confirmation');

reset role;
set local role service_role;
select isnt(
  public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'Marta Silva', 'Marta.S@exemplo.pt',
    '910000000', null, 'v1', encode(sha256(convert_to('token-da-marta-0000000000000000000000', 'UTF8')), 'hex'), 'rede-1'),
  null, 'the server stores a public request');
select is((select count(*)::int from public.appointments where origin = 'public'), 0,
          'it reaches the agenda only after the email is confirmed');
select throws_ok(
  $$select public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '10:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('b', 64), 'rede-1')$$,
  'PT409', null, 'a taken time is refused');
select throws_ok(
  $$select public.request_public_booking('nao-existe', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000001', pg_temp.at(7, '09:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('c', 64), 'rede-1')$$,
  'PT404', null, 'an unknown page is refused');
select is(public.confirm_public_booking('token-errado-000000000000000000000000'), false, 'a wrong token confirms nothing');
select is(public.confirm_public_booking('token-da-marta-0000000000000000000000'), true, 'the email link confirms the request');
select results_eq(
  $$select status::text, patient_id from public.appointments where origin = 'public'$$,
  $$values ('requested'::text, null::uuid)$$,
  'and puts it on the agenda as requested, without a patient yet');
select is(public.confirm_public_booking('token-da-marta-0000000000000000000000'), false, 'a link works once');

-- Rate limit: 3 requests a day per email.
select lives_ok(
  $$select public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000002', pg_temp.at(14, '15:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('d', 64), 'rede-1')$$,
  'a second request from the same email');
select lives_ok(
  $$select public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000002', pg_temp.at(21, '14:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('e', 64), 'rede-1')$$,
  'a third');
select throws_ok(
  $$select public.request_public_booking('prof-a', '30000000-0000-0000-0000-000000000001',
      '40000000-0000-0000-0000-000000000002', pg_temp.at(21, '15:00'), 'Marta Silva', 'marta.s@exemplo.pt',
      '910000000', null, 'v1', repeat('f', 64), 'rede-1')$$,
  'PT429', null, 'the fourth in a day is refused');

reset role;
update public.booking_requests set expires_at = now() - interval '1 minute' where email_token_hash = repeat('d', 64);
set local role service_role;
select is(public.delete_expired_booking_requests(), 1, 'requests not confirmed in time are deleted');

-- ---------------------------------------------------------------------------
-- The professional approves the public request
-- ---------------------------------------------------------------------------
reset role;
insert into public.patients (id, professional_id, name, email, status)
  values ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', 'Marta Silva', null, 'no_app');

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select results_eq(
  $$select name, email, phone from public.booking_requests where email_confirmed_at is not null$$,
  $$values ('Marta Silva'::text, 'marta.s@exemplo.pt'::text, '910000000'::text)$$,
  'she reads the name and contacts of a confirmed public request');
select throws_ok($$select email_token_hash from public.booking_requests$$, '42501', null, 'never the token''s hash');
select throws_ok(
  $$insert into public.appointments (professional_id, patient_id, consult_type_id, location_id, starts_at, status, origin)
      values ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-000000000001',
              '30000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000001',
              pg_temp.at(7, '09:30'), 'confirmed', 'professional')$$,
  '23P01', null, 'a public request holds its time');
select lives_ok(
  $$update public.appointments set patient_id = '10000000-0000-0000-0000-000000000004', status = 'confirmed'
      where origin = 'public'$$,
  'she links the patient and confirms');
select lives_ok(
  $$update public.booking_requests set patient_id = '10000000-0000-0000-0000-000000000004'
      where email_confirmed_at is not null$$,
  'and links the request to the patient');

select * from finish();
rollback;
