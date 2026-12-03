-- INU-63: library of support documents and the documents each patient gets. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'bruno.c@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
-- Prof A: Ana (active), Gil (no app, no email), Bruno (active). Prof B: Dora (no app).
insert into public.patients (id, professional_id, auth_user_id, name, email, status, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1',
   'Ana Martins', 'ana.m@exemplo.pt', 'active', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c2',
   'Bruno Costa', 'bruno.c@exemplo.pt', 'active', now());
insert into public.patients (id, professional_id, name) values
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Gil Matos'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000b1', 'Dora Reis');

-- Library files (made up), under "<professional_id>/<file>".
insert into public.library_documents (id, professional_id, name, storage_path) values
  ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Guia do prato (inventado)',
   '00000000-0000-0000-0000-0000000000a1/guia-prato.pdf'),
  ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Lista de compras (inventada)',
   '00000000-0000-0000-0000-0000000000a1/lista-compras.pdf'),
  ('50000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000b1', 'Documento da Prof B (inventado)',
   '00000000-0000-0000-0000-0000000000b1/outro.pdf');
insert into storage.objects (bucket_id, name) values
  ('documents', '00000000-0000-0000-0000-0000000000a1/guia-prato.pdf'),
  ('documents', '00000000-0000-0000-0000-0000000000a1/lista-compras.pdf'),
  ('documents', '00000000-0000-0000-0000-0000000000b1/outro.pdf');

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
-- The old per-patient table is gone
-- ---------------------------------------------------------------------------
select hasnt_table('public', 'documents', 'the per-patient documents table is replaced');

-- ---------------------------------------------------------------------------
-- Professional A gives and takes back documents, for a no_app and an active patient
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select results_eq($$select count(*)::int from public.library_documents$$, array[2], 'she sees only her own library');
select lives_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001')$$,
  'she gives a library document to a patient without the app');
select lives_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
    ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002'),
    ('10000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000002')$$,
  'she gives library documents to active patients');
select throws_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001')$$,
  '23505', null, 'the same document is given once');
select throws_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003')$$,
  '42501', null, 'she cannot give another professional''s document');
select throws_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'she cannot give a document to another professional''s patient');
select isnt_empty(
  $$delete from public.patient_documents
    where patient_id = '10000000-0000-0000-0000-000000000002' and library_document_id = '50000000-0000-0000-0000-000000000001'
    returning id$$,
  'she takes a document back from a patient without the app');
select lives_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002')$$,
  'and gives her another one');
select results_eq(
  $$select count(*)::int from storage.objects where bucket_id = 'documents'$$, array[2],
  'she reads only her library''s files');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-0000-0000-0000000000a1/novo.pdf')$$,
  'she uploads a file in her own folder');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-0000-0000-0000000000b1/novo.pdf')$$,
  '42501', null, 'she cannot upload in another professional''s folder');
reset role;

-- Without the second step she sees nothing of the library.
select set_config('request.jwt.claims', json_build_object(
  'sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
select is_empty($$select * from public.library_documents$$, 'without the second step the library is closed');
reset role;

-- ---------------------------------------------------------------------------
-- Ana, in the app: only the documents ticked for her, and their files
-- ---------------------------------------------------------------------------
select pg_temp.as_patient('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select results_eq($$select library_document_id::text from public.patient_documents order by 1$$,
  array['50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002'],
  'she reads only her own patient_documents rows');
select results_eq($$select name from public.library_documents order by name$$,
  array['Guia do prato (inventado)', 'Lista de compras (inventada)'],
  'she reads only the library documents ticked for her');
select results_eq($$select count(*)::int from storage.objects where bucket_id = 'documents'$$, array[2],
  'she reads only the files ticked for her');
select isnt_empty(
  $$update public.patient_documents set seen_at = now()
    where library_document_id = '50000000-0000-0000-0000-000000000001' returning id$$,
  'she marks a document as seen');
select throws_ok(
  $$update public.patient_documents set library_document_id = '50000000-0000-0000-0000-000000000003'
    where library_document_id = '50000000-0000-0000-0000-000000000001'$$,
  'P0001', null, 'she changes nothing but seen_at');
select throws_ok(
  $$insert into public.patient_documents (patient_id, library_document_id) values
    ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003')$$,
  '42501', null, 'she cannot give herself a document');
reset role;

-- Bruno has only the shopping list: never the guide, never the library, never Ana's rows.
select pg_temp.as_patient('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select results_eq($$select name from public.library_documents$$, array['Lista de compras (inventada)'],
  'another patient does not see the whole library');
select results_eq($$select count(*)::int from public.patient_documents$$, array[1],
  'another patient does not see Ana''s documents');
select results_eq(
  $$select name from storage.objects where bucket_id = 'documents'$$,
  array['00000000-0000-0000-0000-0000000000a1/lista-compras.pdf'],
  'another patient reads only her own file');
reset role;

-- ---------------------------------------------------------------------------
-- Removing a document from the library removes it from every patient
-- ---------------------------------------------------------------------------
select pg_temp.as_professional('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select isnt_empty(
  $$delete from public.library_documents where id = '50000000-0000-0000-0000-000000000002' returning id$$,
  'she removes the shopping list from the library');
reset role;
select is((select count(*)::int from public.patient_documents where library_document_id = '50000000-0000-0000-0000-000000000002'),
  0, 'it is gone from Ana, Gil and Bruno');
select pg_temp.as_patient('00000000-0000-0000-0000-0000000000c2');
set local role authenticated;
select is_empty($$select * from storage.objects where bucket_id = 'documents'$$,
  'Bruno no longer reads its file');
reset role;

select * from finish();
rollback;
