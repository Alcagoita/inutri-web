-- INU-73: category of the library documents. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'ana.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
insert into public.patients (id, professional_id, auth_user_id, name, email, status, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1',
   'Ana Martins', 'ana.m@exemplo.pt', 'active', now());

-- Prof A's library: the guide is ticked for Ana, the recipe book is not. Prof B has her own.
insert into public.library_documents (id, professional_id, name, storage_path) values
  ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Guia do prato (inventado)',
   '00000000-0000-0000-0000-0000000000a1/guia-prato.pdf'),
  ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Receitas de outono (inventadas)',
   '00000000-0000-0000-0000-0000000000a1/receitas.pdf'),
  ('50000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000b1', 'Documento da Prof B (inventado)',
   '00000000-0000-0000-0000-0000000000b1/outro.pdf');
insert into public.patient_documents (patient_id, library_document_id) values
  ('10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001');

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;
create function pg_temp.category(p_id text) returns text language sql as $$
  select category::text from public.library_documents where id = p_id::uuid;
$$;

select is(pg_temp.category('50000000-0000-0000-0000-000000000001'), 'document',
          'a document without a category is a support document');
select throws_ok(
  $$update public.library_documents set category = 'video' where id = '50000000-0000-0000-0000-000000000001'$$,
  '22P02', null, 'a value outside the list is refused');
select throws_ok(
  $$update public.library_documents set category = null where id = '50000000-0000-0000-0000-000000000001'$$,
  '23502', null, 'the category is required');

-- Professional A, with the second step
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$insert into public.library_documents (professional_id, name, storage_path, category) values
    ('00000000-0000-0000-0000-0000000000a1', 'Registo de hábitos (inventado)',
     '00000000-0000-0000-0000-0000000000a1/habitos.pdf', 'tool')$$,
  'she uploads a document with a category');
update public.library_documents set category = 'recipe' where id = '50000000-0000-0000-0000-000000000002';
select is(pg_temp.category('50000000-0000-0000-0000-000000000002'), 'recipe', 'she sets the category');
update public.library_documents set category = 'tool' where id = '50000000-0000-0000-0000-000000000001';
select is(pg_temp.category('50000000-0000-0000-0000-000000000001'), 'tool', 'and changes it');
select is((select updated_at from public.library_documents where id = '50000000-0000-0000-0000-000000000001'), null,
          'changing the category does not mark the document as updated');
reset role;

-- Without the second step, or another professional: nothing changes
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
update public.library_documents set category = 'recipe' where id = '50000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
update public.library_documents set category = 'recipe' where id = '50000000-0000-0000-0000-000000000001';
reset role;
select is(pg_temp.category('50000000-0000-0000-0000-000000000001'), 'tool',
          'without the second step, or as another professional, the category does not change');

-- Ana, in the app
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select results_eq($$select category::text from public.library_documents$$, array['tool'],
                  'the patient reads the category of the documents ticked for her');
select is_empty($$select category from public.library_documents where id <> '50000000-0000-0000-0000-000000000001'$$,
                'and never the category of the rest of the library');
update public.library_documents set category = 'document' where id = '50000000-0000-0000-0000-000000000001';
update public.library_documents set category = 'document' where id = '50000000-0000-0000-0000-000000000002';
reset role;
select is(pg_temp.category('50000000-0000-0000-0000-000000000001'), 'tool', 'the patient cannot change the category');
select is(pg_temp.category('50000000-0000-0000-0000-000000000002'), 'recipe', 'nor that of other documents');

select * from finish();
rollback;
