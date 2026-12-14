-- INU-11: the private clinical record never reaches the app. Made-up data only.
-- Run with: npx supabase test db
-- The app reads through the same Data API with the patient's session, so these checks are what the app's API returns.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
-- Prof A: Ana (active in the app) and Gil (no app, no email).
insert into public.patients (id, professional_id, auth_user_id, name, email, status, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1',
   'Ana Martins', 'ana.m@exemplo.pt', 'active', now());
insert into public.patients (id, professional_id, name) values
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Gil Matos');

insert into public.clinical_records (patient_id, profession, doctor) values
  ('10000000-0000-0000-0000-000000000001', 'Profissão inventada', 'Médico inventado');
insert into public.clinical_notes (patient_id, consult_date, text) values
  ('10000000-0000-0000-0000-000000000001', current_date - 7, 'Nota inventada');
insert into public.clinical_attachments (patient_id, name, storage_path) values
  ('10000000-0000-0000-0000-000000000001', 'Análises inventadas', '10000000-0000-0000-0000-000000000001/a1.pdf');
insert into storage.objects (bucket_id, name) values
  ('clinical', '10000000-0000-0000-0000-000000000001/a1.pdf');

create function pg_temp.as_professional(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', 'aal2',
    'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
  )::text, true);
$$;
create function pg_temp.as_patient(p_sub text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated', 'aal', 'aal1')::text, true);
$$;

-- ---------------------------------------------------------------------------
-- The patient, in the app, never reads or writes any of it, not even her own
-- ---------------------------------------------------------------------------
select pg_temp.as_patient('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is_empty($$select * from public.clinical_records$$, 'the app never returns the clinical record');
select is_empty($$select * from public.clinical_notes$$, 'the app never returns consult notes');
select is_empty($$select * from public.clinical_attachments$$, 'the app never returns clinical attachments');
select is_empty($$select * from storage.objects where bucket_id = 'clinical'$$, 'the app never returns clinical files');
select throws_ok(
  $$insert into public.clinical_notes (patient_id, consult_date, text)
    values ('10000000-0000-0000-0000-000000000001', current_date, 'Escrita pela paciente')$$,
  '42501', null, 'she cannot write a consult note');
select throws_ok(
  $$insert into public.clinical_records (patient_id, profession) values ('10000000-0000-0000-0000-000000000002', 'x')$$,
  '42501', null, 'she cannot write a clinical record');
select is_empty(
  $$update public.clinical_records set profession = 'mudado' returning patient_id$$,
  'she cannot change her clinical record');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('clinical', '10000000-0000-0000-0000-000000000001/b.pdf')$$,
  '42501', null, 'she cannot upload a clinical file');
reset role;

-- Signed out (anon): nothing at all.
set local role anon;
select throws_ok($$select * from public.clinical_records$$, '42501', null, 'signed out: no access to the clinical record');
select throws_ok($$select * from public.clinical_notes$$, '42501', null, 'signed out: no access to consult notes');
reset role;

-- ---------------------------------------------------------------------------
-- Her professional reads and writes it, for a patient with or without the app
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select results_eq($$select count(*)::int from public.clinical_records$$, array[1], 'her professional reads the record');
select results_eq($$select count(*)::int from public.clinical_notes$$, array[1], 'and the notes');
select results_eq($$select count(*)::int from public.clinical_attachments$$, array[1], 'and the attachments');
select results_eq($$select count(*)::int from storage.objects where bucket_id = 'clinical'$$, array[1], 'and the files');
select lives_ok(
  $$insert into public.clinical_records (patient_id, profession) values ('10000000-0000-0000-0000-000000000002', 'Profissão inventada')$$,
  'she fills the record of a patient without the app');
select lives_ok(
  $$insert into public.clinical_notes (patient_id, consult_date, text)
    values ('10000000-0000-0000-0000-000000000002', current_date, 'Primeira consulta inventada')$$,
  'she writes a note for a patient without the app');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('clinical', '10000000-0000-0000-0000-000000000002/c.pdf')$$,
  'she attaches a file in the patient''s folder');
reset role;

-- ---------------------------------------------------------------------------
-- Another professional never sees it
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
select is_empty($$select * from public.clinical_records$$, 'another professional: no record');
select is_empty($$select * from public.clinical_notes$$, 'another professional: no notes');
select is_empty($$select * from storage.objects where bucket_id = 'clinical'$$, 'another professional: no files');
select throws_ok(
  $$insert into public.clinical_notes (patient_id, consult_date, text)
    values ('10000000-0000-0000-0000-000000000001', current_date, 'x')$$,
  '42501', null, 'another professional cannot write a note');
reset role;

-- ---------------------------------------------------------------------------
-- Without the login's second step, her own professional sees nothing either (INU-45)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000a1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is_empty($$select * from public.clinical_notes$$, 'aal1: notes hidden');
reset role;

select * from finish();
rollback;
