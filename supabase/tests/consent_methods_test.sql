-- INU-58: consent in the app, by email, or manual (only without an email). Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

-- Eva: no app, no email. Joana: in the app, with an email. Rui: no app, with an email.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Rui Teles', 'rui.t@exemplo.pt', 'no_app', null, null);

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

create function pg_temp.hash(p_token text) returns text language sql as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Coherence, enforced by the table
-- ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.consents (patient_id, text_version) values ('10000000-0000-0000-0000-000000000002', 'v1')$$,
  '23502', null, 'the method is always stated');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000002', 'v1', 'email', 'professional')$$,
  '23514', null, 'an email consent is recorded by the patient');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000001', 'v1', 'manual', 'patient')$$,
  '23514', null, 'a manual consent is recorded by the professional');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by, document_path)
    values ('10000000-0000-0000-0000-000000000002', 'v1', 'app', 'patient', '10000000-0000-0000-0000-000000000002/a.pdf')$$,
  '23514', null, 'a signed document only with a manual consent');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by, document_path)
    values ('10000000-0000-0000-0000-000000000001', 'v1', 'manual', 'professional', '10000000-0000-0000-0000-000000000002/a.pdf')$$,
  '23514', null, 'the signed document sits in the patient''s own folder');

-- ---------------------------------------------------------------------------
-- Professional A, with the second step
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');

select lives_ok(
  $$insert into public.consents (patient_id, text_version, accepted_at, method, recorded_by, document_path)
    values ('10000000-0000-0000-0000-000000000001', 'v1', current_date - 2, 'manual', 'professional',
            '10000000-0000-0000-0000-000000000001/consentimento.pdf')$$,
  'professional records a manual consent for her patient without an email');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, accepted_at, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000001', 'v1', now() + interval '2 days', 'manual', 'professional')$$,
  '23514', null, 'a manual consent cannot be dated in the future');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000003', 'v1', 'manual', 'professional')$$,
  '42501', null, 'professional cannot record a manual consent for a patient with an email');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000001', 'v1', 'app', 'patient')$$,
  '42501', null, 'professional never writes an app consent');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000003', 'v1', 'email', 'patient')$$,
  '42501', null, 'professional never writes an email consent');
select is((select count(id)::int from public.consents where patient_id = '10000000-0000-0000-0000-000000000001'), 1,
          'professional reads the consents of her patient without the app');
select throws_ok($$select document_path from public.consents$$, '42501', null,
                 'document_path is not read through the API');
select is((select public.consent_document_path(id) from public.consents where patient_id = '10000000-0000-0000-0000-000000000001'),
          '10000000-0000-0000-0000-000000000001/consentimento.pdf', 'professional gets the signed document of her patient');
select throws_ok(
  $$update public.consents set text_version = 'v2' where patient_id = '10000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'a consent is never changed');
select throws_ok($$delete from public.consents where patient_id = '10000000-0000-0000-0000-000000000001'$$,
                 '42501', null, 'a consent is never deleted');

select lives_ok(
  $$insert into public.consent_requests (patient_id, text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000003', 'v1', pg_temp.hash('pedido-do-rui-0000000000000000000001'), now() + interval '14 days')$$,
  'professional asks by email for a patient with an email');
select throws_ok(
  $$insert into public.consent_requests (patient_id, text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000001', 'v1', pg_temp.hash('pedido-da-eva-0000000000000000000001'), now() + interval '14 days')$$,
  '42501', null, 'professional cannot ask by email for a patient without an email');
select is((select count(id)::int from public.consent_requests), 1, 'professional reads her requests');
select throws_ok($$select token_hash from public.consent_requests$$, '42501', null, 'nobody reads a token''s hash');
select throws_ok($$select public.accept_consent('pedido-do-rui-0000000000000000000001')$$, '42501', null,
                 'the website cannot accept a consent itself');

-- Without the second step, and another professional
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000001', 'v1', 'manual', 'professional')$$,
  '42501', null, 'without the second step there is no manual consent');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000001', 'v1', 'manual', 'professional')$$,
  '42501', null, 'another professional cannot record a consent for her');
select is((select count(id)::int from public.consent_requests), 0, 'another professional reads no requests');
reset role;

-- ---------------------------------------------------------------------------
-- Accepting by email (the server, with the service role)
-- ---------------------------------------------------------------------------
insert into public.consent_requests (patient_id, text_version, token_hash, sent_at, expires_at, used_at) values
  ('10000000-0000-0000-0000-000000000002', 'v1', pg_temp.hash('pedido-da-joana-000000000000000000001'), now(), now() + interval '14 days', null),
  ('10000000-0000-0000-0000-000000000003', 'v1', pg_temp.hash('pedido-expirado-000000000000000000001'), now() - interval '20 days', now() - interval '6 days', null),
  ('10000000-0000-0000-0000-000000000003', 'v1', pg_temp.hash('pedido-ja-usado-000000000000000000001'), now() - interval '2 days', now() + interval '12 days', now() - interval '1 day');

set local role anon;
select throws_ok($$select public.accept_consent('pedido-da-joana-000000000000000000001')$$, '42501', null,
                 'signed out, nobody calls the function directly');
reset role;

set local role service_role;
select is(public.accept_consent('pedido-da-joana-000000000000000000001'), true, 'a valid token is accepted');
select is(public.accept_consent('pedido-da-joana-000000000000000000001'), false, 'a token works only once');
select is(public.accept_consent('pedido-expirado-000000000000000000001'), false, 'an expired token writes nothing');
select is(public.accept_consent('pedido-ja-usado-000000000000000000001'), false, 'a used token writes nothing');
select is(public.accept_consent('token-errado-000000000000000000000001'), false, 'a wrong token writes nothing');
reset role;

select results_eq(
  $$select patient_id::text, method::text, recorded_by::text, text_version from public.consents where method = 'email'$$,
  $$values ('10000000-0000-0000-0000-000000000002', 'email', 'patient', 'v1')$$,
  'only the valid token wrote a consent: email, by the patient, with the request''s text version');
select isnt((select used_at from public.consent_requests where token_hash = pg_temp.hash('pedido-da-joana-000000000000000000001')),
            null, 'the accepted request is marked used');

-- ---------------------------------------------------------------------------
-- The patient in the app
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');

select is((select count(id)::int from public.consents where method = 'app'), 0,
          'an email consent does not count for the app: she still has to give one there');
select lives_ok(
  $$insert into public.consents (patient_id, text_version, accepted_at, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000002', 'v1', '2020-01-01', 'app', 'patient')$$,
  'the patient gives her consent in the app');
select is((select accepted_at from public.consents where method = 'app'), now(),
          'the server sets when an app consent was given, whatever date was sent');
select is((select count(id)::int from public.consents), 2, 'she reads both of her consents, email and app');
select throws_ok(
  $$insert into public.consents (patient_id, text_version, method, recorded_by)
    values ('10000000-0000-0000-0000-000000000002', 'v1', 'manual', 'professional')$$,
  '42501', null, 'the patient cannot record a manual consent');
select throws_ok($$select document_path from public.consents$$, '42501', null, 'the patient never reads document_path');
select is((select count(id)::int from public.consent_requests), 0, 'the patient never reads requests');
reset role;

select * from finish();
rollback;
