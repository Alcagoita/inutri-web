-- INU-101: anamnesis by sections, usual food day and the questionnaire before the first consult. Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(91);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'lara.s@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');
-- Prof A: Eva (no app, no email), Joana (active), Rui (no app, with an email), Lara (active, never asked).
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Rui Teles', 'rui.t@exemplo.pt', 'no_app', null, null),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a1', 'Lara Sá', 'lara.s@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c2', now());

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
-- The shape: the old free-text fields are gone, unknown sections and keys are refused
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'clinical_records'
     and column_name in ('history', 'usual_medication', 'allergies', 'lab_results', 'habits', 'weight_history', 'goals')),
  0, 'the old free-text fields of the clinical record are gone');
select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'clinical_notes' and data_type = 'text' and is_nullable = 'YES'
     and column_name in ('changed_medication', 'changed_symptoms', 'changed_appetite', 'changed_sleep',
                         'changed_activity', 'recall_24h')),
  6, 'each consult note has the quick review, all optional');
select is(
  (select count(*)::int from unnest(enum_range(null::public.anamnesis_section)) s where public.anamnesis_keys(s) is null),
  0, 'every section has its keys');
select is(
  (select count(*)::int from unnest(enum_range(null::public.anamnesis_section)) s
   where not coalesce(public.intake_keys(s::text) <@ public.anamnesis_keys(s), true)),
  0, 'every questionnaire key exists in the anamnesis');

-- ---------------------------------------------------------------------------
-- The professional reads and edits the anamnesis, of a patient without the app and of an active one
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
set local role authenticated;
select lives_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content)
    values ('10000000-0000-0000-0000-000000000001', 'digestive', '{"symptoms": "Sintoma inventado"}')$$,
  'she writes a section of a patient without the app');
select lives_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content, updated_by, patient_filled_at, updated_at)
    values ('10000000-0000-0000-0000-000000000002', 'allergies', '{"allergies": "Amendoim"}', 'patient', now(), '2020-01-01'),
           ('10000000-0000-0000-0000-000000000002', 'medication', '{"glp1_since": "2026-01-10"}', 'professional', null, now())$$,
  'and sections of an active patient');
select results_eq(
  $$select updated_by::text, patient_filled_at, updated_at from public.anamnesis_sections where section = 'allergies'$$,
  $$values ('professional', null::timestamptz, now())$$,
  'the database says who changed it and when, whatever was sent');
select results_eq(
  $$update public.anamnesis_sections set content = '{"symptoms": "Outro sintoma"}' where section = 'digestive'
    returning content ->> 'symptoms'$$,
  array['Outro sintoma'], 'she edits a section');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section) values ('10000000-0000-0000-0000-000000000001', 'digestive')$$,
  '23505', null, 'one row per patient and section');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section) values ('10000000-0000-0000-0000-000000000001', 'outra')$$,
  '22P02', null, 'an unknown section is refused');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content)
    values ('10000000-0000-0000-0000-000000000001', 'lifestyle', '{"symptoms": "x"}')$$,
  '23514', null, 'a key of another section is refused');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content)
    values ('10000000-0000-0000-0000-000000000001', 'lifestyle', '{"sleep": 7}')$$,
  '23514', null, 'every field is a text');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content)
    values ('10000000-0000-0000-0000-000000000001', 'lifestyle', '[]')$$,
  '23514', null, 'the content is an object');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section, content)
    values ('10000000-0000-0000-0000-000000000001', 'medication', '{"glp1_since": "2026-02-31"}')$$,
  '23514', null, 'glp1_since is a real date');

select lives_ok(
  $$insert into public.usual_day_meals (patient_id, position, name, "time", foods, filled_by)
    values ('10000000-0000-0000-0000-000000000001', 1, 'Pequeno-almoço', '08:00', 'Pão com queijo', 'patient'),
           ('10000000-0000-0000-0000-000000000002', 1, 'Almoço', null, 'Sopa', 'professional')$$,
  'she writes the usual day, with or without the app');
select results_eq($$select distinct filled_by::text from public.usual_day_meals$$, array['professional'],
                  'her meals are marked as hers, whatever was sent');
select results_eq(
  $$update public.usual_day_meals set position = 2, drinks = 'Água' where name = 'Almoço' returning position, drinks$$,
  $$values (2, 'Água')$$, 'she edits and moves a meal');
select lives_ok($$delete from public.usual_day_meals where name = 'Pequeno-almoço'$$, 'she removes a meal');
select throws_ok(
  $$insert into public.usual_day_meals (patient_id, position, name) values ('10000000-0000-0000-0000-000000000001', 1, ' ')$$,
  '23514', null, 'a meal has a name');
select lives_ok(
  $$insert into public.clinical_notes (patient_id, consult_date, text, changed_sleep, recall_24h)
    values ('10000000-0000-0000-0000-000000000001', current_date, 'Nota inventada', 'Dorme melhor', 'Sopa e fruta')$$,
  'she writes the quick review of a consult');

-- ---------------------------------------------------------------------------
-- Asking for the questionnaire
-- ---------------------------------------------------------------------------
select lives_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000002', 'app')$$,
  'in the app, for an active patient');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000003', 'app')$$,
  '42501', null, 'not in the app for a patient without it');
select lives_ok(
  $$insert into public.intake_requests (patient_id, channel, consent_text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000003', 'email', 'v1', pg_temp.hash('primeiro-link-do-rui-00000000000000000001'), now() + interval '14 days')$$,
  'by email, for a patient with an email and without the app');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel, consent_text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000001', 'email', 'v1', pg_temp.hash('link-da-eva'), now() + interval '14 days')$$,
  '42501', null, 'not by email for a patient without an email');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel, consent_text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000002', 'email', 'v1', pg_temp.hash('link-da-joana'), now() + interval '14 days')$$,
  '42501', null, 'not by email for an active patient');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000003', 'email')$$,
  '23514', null, 'an email request has a token, an end and a consent text');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel, token_hash)
    values ('10000000-0000-0000-0000-000000000002', 'app', pg_temp.hash('x'))$$,
  '23514', null, 'an app request has no token');
select throws_ok($$select token_hash from public.intake_requests$$, '42501', null, 'nobody reads a token''s hash');
select is((select count(id)::int from public.intake_requests), 2, 'she reads her requests');
select throws_ok(
  $$insert into public.intake_responses (patient_id, channel) values ('10000000-0000-0000-0000-000000000002', 'app')$$,
  '42501', null, 'she never writes the patient''s answers');
select throws_ok($$select public.get_intake('primeiro-link-do-rui-00000000000000000001')$$, '42501', null,
                 'the website cannot use the link''s functions itself');
select throws_ok($$select public.close_intake('10000000-0000-0000-0000-000000000002', 'app')$$, '42501', null,
                 'nor submit for a patient');
reset role;

-- ---------------------------------------------------------------------------
-- The patient in the app: sends her answers and never reads the anamnesis
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
set local role authenticated;
select is_empty($$select * from public.anamnesis_sections$$, 'the patient never reads the anamnesis');
select is_empty($$select * from public.usual_day_meals$$, 'nor the usual day');
select is_empty($$select id from public.intake_requests$$, 'nor the requests');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section) values ('10000000-0000-0000-0000-000000000002', 'digestive')$$,
  '42501', null, 'she never writes the anamnesis');
select throws_ok(
  $$insert into public.usual_day_meals (patient_id, position, name) values ('10000000-0000-0000-0000-000000000002', 1, 'Lanche')$$,
  '42501', null, 'nor the usual day');
select is_empty($$update public.anamnesis_sections set content = '{}' returning id$$, 'nor changes it');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000002', 'app')$$,
  '42501', null, 'she does not ask for it herself');
select is(public.get_my_intake(), '{"open": true, "answers": {}, "submitted_at": null}'::jsonb,
          'the app sees the open request and an empty draft, nothing of the anamnesis');
select is(public.submit_my_intake(), false, 'with nothing saved there is nothing to submit');
select is(public.save_my_intake('{"lifestyle": {"sleep": "6 horas"}}'), true, 'she saves a draft');
select is(public.get_my_intake() -> 'answers', '{"lifestyle": {"sleep": "6 horas"}}'::jsonb, 'and continues it later');
select throws_ok($$select public.save_my_intake('{"digestive": {"symptoms": "x"}}')$$, '23514', null,
                 'a section outside the questionnaire is refused');
select throws_ok($$select public.save_my_intake('{"lifestyle": {"stress": "x"}}')$$, '23514', null,
                 'so is a key outside the questionnaire');
select throws_ok($$select public.save_my_intake('{"usual_day_meals": [{"name": "Lanche", "kcal": "100"}]}')$$, '23514', null,
                 'and an unknown meal field');
select throws_ok($$select public.save_my_intake('{"usual_day_meals": [{"name": "Lanche", "time": "25:00"}]}')$$, '23514', null,
                 'and a time that does not exist');
select throws_ok(
  $$select public.save_my_intake(jsonb_build_object('lifestyle', jsonb_build_object('sleep', repeat('a', 100001))))$$,
  '23514', null, 'and an answer without end');
select is(public.save_my_intake('{
    "medication": {"medication": "Vitamina D", "glp1_since": "2026-02-05"},
    "allergies": {"allergies": "Marisco", "intolerances": "Lactose"},
    "lifestyle": {"sleep": "7 horas", "physical_activity": " "},
    "motivation_goals": {"goals": ""},
    "usual_day_meals": [
      {"name": "Pequeno-almoço", "time": "08:30", "place": "Casa", "foods": "Iogurte", "drinks": "Café"},
      {"name": "", "time": "", "foods": ""},
      {"name": "", "time": "", "foods": "Uma maçã"}]}'), true, 'she saves the whole questionnaire');
select is(public.submit_my_intake(), true, 'and submits it');
select is(public.get_my_intake(), jsonb_build_object('open', false, 'answers', null, 'submitted_at', now()),
          'afterwards she only sees when she submitted');
select is(public.save_my_intake('{}'), false, 'submitted answers are not changed');
select is(public.submit_my_intake(), false, 'nor submitted twice');
select is_empty($$select * from public.anamnesis_sections$$, 'she still reads nothing of the anamnesis');
select is_empty($$select * from public.intake_responses$$, 'nor the table of answers');

-- Another active patient, never asked: nothing open, and nothing of Joana's.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select is(public.get_my_intake(), '{"open": false, "answers": null, "submitted_at": null}'::jsonb,
          'a patient who was not asked has no questionnaire');
select is(public.save_my_intake('{}'), false, 'and cannot send one');
reset role;

-- What the submission wrote
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
set local role authenticated;
select results_eq(
  $$select section::text, content, updated_by::text, patient_filled_at = now() from public.anamnesis_sections
    where patient_id = '10000000-0000-0000-0000-000000000002' order by anamnesis_sections.section$$,
  $$values
    ('medication', '{"medication": "Vitamina D", "glp1_since": "2026-01-10", "glp1_name": "Paciente: desde 05/02/2026"}'::jsonb, 'patient', true),
    ('allergies', jsonb_build_object('allergies', E'Amendoim\nPaciente: Marisco', 'intolerances', 'Lactose'), 'patient', true),
    ('usual_day', '{}'::jsonb, 'patient', true),
    ('lifestyle', '{"sleep": "7 horas"}'::jsonb, 'patient', true)$$,
  'her answers are in the sections, after what the professional wrote; empty answers write nothing');
select results_eq(
  $$select position, name, "time", place, foods, drinks, filled_by::text from public.usual_day_meals
    where patient_id = '10000000-0000-0000-0000-000000000002' order by position$$,
  $$values (2, 'Almoço', null::time, null, 'Sopa', 'Água', 'professional'),
           (3, 'Pequeno-almoço', '08:30'::time, 'Casa', 'Iogurte', 'Café', 'patient'),
           (4, 'Refeição', null, null, 'Uma maçã', null, 'patient')$$,
  'her meals are added after the professional''s');
select is((select answers #>> '{allergies,allergies}' from public.intake_responses), 'Marisco',
          'the professional reads the original answers');
select results_eq(
  $$update public.anamnesis_sections set content = '{"sleep": "7 a 8 horas"}'
    where patient_id = '10000000-0000-0000-0000-000000000002' and section = 'lifestyle'
    returning updated_by::text, patient_filled_at$$,
  $$values ('professional', now())$$, 'her edit keeps "Preenchido pela paciente"');
select results_eq(
  $$update public.usual_day_meals set foods = 'Duas maçãs' where name = 'Refeição' returning filled_by::text$$,
  array['patient'], 'an edited meal is still the one the patient added');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000002', 'app')$$,
  '42501', null, 'she cannot ask again after it was submitted');
reset role;
select throws_ok(
  $$update public.intake_responses set answers = '{}' where patient_id = '10000000-0000-0000-0000-000000000002'$$,
  '23514', null, 'submitted answers never change, not even by the server');

-- ---------------------------------------------------------------------------
-- The email link
-- ---------------------------------------------------------------------------
set local role anon;
select throws_ok($$select public.get_intake('primeiro-link-do-rui-00000000000000000001')$$, '42501', null,
                 'signed out, nobody calls the functions directly');
select throws_ok($$select * from public.intake_responses$$, '42501', null, 'nor reads the answers');
reset role;

set local role service_role;
select is(public.get_intake('primeiro-link-do-rui-00000000000000000001'),
          '{"open": true, "consent_text_version": "v1", "consent_given": false, "answers": {}}'::jsonb,
          'the link shows the questionnaire: no name, nothing of the anamnesis');
select is(public.save_intake('primeiro-link-do-rui-00000000000000000001', '{}'), false, 'no answer before the consent');
select is(public.submit_intake('primeiro-link-do-rui-00000000000000000001'), false, 'nor submitting');
select is(public.accept_intake_consent('primeiro-link-do-rui-00000000000000000001'), true, 'the patient accepts on the link page');
select is(public.accept_intake_consent('primeiro-link-do-rui-00000000000000000001'), true, 'a second click changes nothing');
select is(public.save_intake('primeiro-link-do-rui-00000000000000000001', '{"weight_history": {"history": "Texto inventado"}}'), true,
          'then saves a draft');
reset role;
select results_eq(
  $$select c.method::text, c.recorded_by::text, c.text_version, q.consent_id = c.id
    from public.consents c join public.intake_requests q on q.patient_id = c.patient_id
    where c.patient_id = '10000000-0000-0000-0000-000000000003'$$,
  $$values ('email', 'patient', 'v1', true)$$, 'one consent is registered, with the version of the text she read');

-- Sending again replaces the link and keeps the draft.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
set local role authenticated;
select lives_ok(
  $$insert into public.intake_requests (patient_id, channel, consent_text_version, token_hash, expires_at)
    values ('10000000-0000-0000-0000-000000000003', 'email', 'v2', pg_temp.hash('segundo-link-do-rui-000000000000000000001'), now() + interval '14 days')$$,
  'she sends the questionnaire again');
reset role;
set local role service_role;
select is(public.get_intake('primeiro-link-do-rui-00000000000000000001'), '{"open": false}'::jsonb,
          'the earlier link says only that it does not work');
select is(public.save_intake('primeiro-link-do-rui-00000000000000000001', '{}'), false, 'an expired link accepts no answers');
select is(public.submit_intake('primeiro-link-do-rui-00000000000000000001'), false, 'and submits nothing');
select is(public.accept_intake_consent('primeiro-link-do-rui-00000000000000000001'), false, 'nor registers a consent');
select is(public.get_intake('segundo-link-do-rui-000000000000000000001'),
          '{"open": true, "consent_text_version": "v2", "consent_given": false, "answers": {"weight_history": {"history": "Texto inventado"}}}'::jsonb,
          'the new link keeps the draft and asks for its own consent');
select is(public.accept_intake_consent('segundo-link-do-rui-000000000000000000001'), true, 'she accepts');
select is(public.submit_intake('segundo-link-do-rui-000000000000000000001'), true, 'and submits');
select is(public.get_intake('segundo-link-do-rui-000000000000000000001'), '{"open": false}'::jsonb, 'a used link shows nothing');
select is(public.save_intake('segundo-link-do-rui-000000000000000000001', '{}'), false, 'and accepts no more answers');
select is(public.get_intake('link-errado-00000000000000000000000000001'), '{"open": false}'::jsonb, 'nor does an unknown link');
select is(public.get_intake(null), '{"open": false}'::jsonb, 'nor no link at all');
reset role;
select is((select content from public.anamnesis_sections where patient_id = '10000000-0000-0000-0000-000000000003'),
          '{"history": "Texto inventado"}'::jsonb, 'the answers sent by the link are in the anamnesis');

-- ---------------------------------------------------------------------------
-- Another professional, and without the second step: nothing
-- ---------------------------------------------------------------------------
create function pg_temp.visible() returns int language sql as $$
  select (select count(*) from public.anamnesis_sections)::int + (select count(*) from public.usual_day_meals)::int
       + (select count(id) from public.intake_requests)::int + (select count(*) from public.intake_responses)::int;
$$;
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is(pg_temp.visible(), 0, 'another professional sees nothing');
select throws_ok(
  $$insert into public.anamnesis_sections (patient_id, section) values ('10000000-0000-0000-0000-000000000001', 'allergies')$$,
  '42501', null, 'and writes nothing');
select throws_ok(
  $$insert into public.intake_requests (patient_id, channel) values ('10000000-0000-0000-0000-000000000004', 'app')$$,
  '42501', null, 'nor asks another''s patient');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is(pg_temp.visible(), 0, 'without the second step her own professional sees nothing');
reset role;

select lives_ok($$delete from public.patients where id = '10000000-0000-0000-0000-000000000003'$$,
                'deleting a patient deletes her questionnaire and consents');

select * from finish();
rollback;
