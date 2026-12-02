-- INU-47: explicit privileges for the Data API roles.
-- Hosted Supabase projects no longer grant new tables and functions in `public` to `authenticated`
-- and `service_role` on their own (auto_expose_new_tables = false), so every read from the website
-- failed with "permission denied". Row-level security still decides which rows each role sees;
-- `anon` (signed out) keeps no access at all.

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Helpers called by the row-level security policies run as the signed-in role.
grant execute on function public.is_professional(), public.my_patient_id(), public.owns_patient(uuid),
  public.plan_patient(uuid), public.version_patient(uuid, boolean), public.meal_patient(uuid, boolean)
  to authenticated;

revoke all on all tables in schema public from anon;
