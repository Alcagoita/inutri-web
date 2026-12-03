-- INU-55: the feedback opens on the feedback day and stays open until the next one. Made-up data only.
-- Run with: npx supabase test db
-- Dates are relative to today in Lisbon (L), so the test holds on any day.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'bruno.c@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt');
insert into public.patients (id, professional_id, auth_user_id, name, email, on_glp1, status, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1',
   'Ana Martins', 'ana.m@exemplo.pt', true, 'active', now()),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c2',
   'Bruno Costa', 'bruno.c@exemplo.pt', false, 'active', now());

create function pg_temp.lisbon_today() returns date language sql as $$
  select (now() at time zone 'Europe/Lisbon')::date;
$$;

-- Ana's first consult is C; each test moves it, as the professional can.
create function pg_temp.first_consult(p_days_ago int) returns void language sql as $$
  update public.patients set first_consult_date = pg_temp.lisbon_today() - p_days_ago
  where id = '10000000-0000-0000-0000-000000000001';
$$;

-- Ana, in the app, sends the feedback of the week that starts `p_start_days_ago` days before today.
-- The dates are worked out before the role switch.
create function pg_temp.send(p_start_days_ago int) returns void language plpgsql as $$
declare
  v_start date := pg_temp.lisbon_today() - p_start_days_ago;
begin
  set local role authenticated;
  perform set_config('request.jwt.claims',
    '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal1"}', true);
  insert into public.feedback (patient_id, week_start, week_end, on_glp1, answers, submitted_at)
  values ('10000000-0000-0000-0000-000000000001', v_start, v_start + 6, true, '{"agua_dias": 5}', now());
  reset role;
exception when others then
  reset role;
  raise;
end $$;

-- ---------------------------------------------------------------------------
-- The window of the first week (C + 1 to C + 7; feedback day C + 8)
-- ---------------------------------------------------------------------------
-- C = L - 7: the first week ends today. Its feedback day is tomorrow.
select pg_temp.first_consult(7);
select throws_ok($$select pg_temp.send(6)$$, '42501', null, 'before the feedback day: refused');

-- C = L - 8: today is the feedback day.
select pg_temp.first_consult(8);
select lives_ok($$select pg_temp.send(7)$$, 'on the feedback day: accepted');
delete from public.feedback;

-- C = L - 14: today is the next feedback day (week_end + 7), the last day the first week is open.
select pg_temp.first_consult(14);
select lives_ok($$select pg_temp.send(13)$$, 'on the next feedback day: still accepted');
delete from public.feedback;

-- C = L - 15: the next feedback day was yesterday.
select pg_temp.first_consult(15);
select throws_ok($$select pg_temp.send(14)$$, '42501', null, 'after the next feedback day: refused');

-- ---------------------------------------------------------------------------
-- Weeks follow the count from the first consult
-- ---------------------------------------------------------------------------
-- C = L - 10: the open week starts at L - 9. A week starting one day later is not one of hers.
select pg_temp.first_consult(10);
select throws_ok($$select pg_temp.send(8)$$, '42501', null, 'a week outside the count is refused');
select throws_ok($$select pg_temp.send(10)$$, '42501', null, 'a week starting on the first consult is refused');
select throws_ok($$select pg_temp.send(11)$$, '42501', null, 'a week before the first consult is refused');
select lives_ok($$select pg_temp.send(9)$$, 'the open week of the count is accepted');

-- ---------------------------------------------------------------------------
-- Editing follows the same window
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal1"}', true);
select isnt_empty(
  $$update public.feedback set answers = '{"agua_dias": 6}' returning id$$,
  'she can change her answers while the week is open');
reset role;

-- Two weeks later the same feedback is closed: C moves back 14 days, so the week started at L - 23.
-- The professional's claims, so the guard on feedback lets the week move.
-- With the login's second step (aal2, authenticator app), as every professional rule requires (INU-45).
select set_config('request.jwt.claims', json_build_object(
  'sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
)::text, true);
select pg_temp.first_consult(24);
update public.feedback set week_start = pg_temp.lisbon_today() - 23, week_end = pg_temp.lisbon_today() - 17;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal1"}', true);
select is_empty(
  $$update public.feedback set answers = '{"agua_dias": 7}' returning id$$,
  'she cannot change it after the next feedback day');
reset role;

-- ---------------------------------------------------------------------------
-- Only her own
-- ---------------------------------------------------------------------------
update public.patients set first_consult_date = pg_temp.lisbon_today() - 10
  where id = '10000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000c1", "role": "authenticated", "aal": "aal1"}', true);
select throws_ok(
  $$insert into public.feedback (patient_id, week_start, week_end, on_glp1, answers)
    values ('10000000-0000-0000-0000-000000000002', current_date - 9, current_date - 3, false, '{}')$$,
  '42501', null, 'she cannot send feedback for another patient');
reset role;

select * from finish();
rollback;
