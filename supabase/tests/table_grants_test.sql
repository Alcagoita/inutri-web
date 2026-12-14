-- INU-47: the Data API roles have explicit privileges, as the hosted project needs.
-- Run with: npx supabase test db (config.jsonc has auto_expose_new_tables = false, like the hosted project).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     -- consents and consent_requests have column privileges on purpose (INU-58): tested in consent_methods_test.sql.
     -- plan_meals, plan_meal_values and professionals too (INU-81): tested in patient_plan_test.sql.
     -- booking_requests too (INU-94): written only by server functions, tested in agenda_test.sql.
     -- intake_requests and intake_responses too (INU-101): tested in anamnesis_test.sql.
     and c.relname not in ('consents', 'consent_requests', 'plan_meals', 'plan_meal_values', 'professionals',
                           'booking_requests', 'intake_requests', 'intake_responses')
     and not (has_table_privilege('authenticated', c.oid, 'select')
              and has_table_privilege('authenticated', c.oid, 'insert')
              and has_table_privilege('authenticated', c.oid, 'update')
              and has_table_privilege('authenticated', c.oid, 'delete'))),
  0, 'signed in: every table and view can be reached, row-level security decides the rows');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     and not has_table_privilege('service_role', c.oid, 'select, insert, update, delete')),
  0, 'server functions (service role) can reach every table and view');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     and has_table_privilege('anon', c.oid, 'select, insert, update, delete')),
  0, 'signed out: no table or view at all');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0, 'every table has row-level security on');

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('is_professional', 'is_professional_account', 'has_second_step', 'my_patient_id',
                       'owns_patient', 'plan_patient', 'version_patient', 'meal_patient', 'start_patient_session',
                       'my_professional_id')
     and not has_function_privilege('authenticated', p.oid, 'execute')),
  0, 'signed in: the access-rule helpers can run');

select * from finish();
rollback;
