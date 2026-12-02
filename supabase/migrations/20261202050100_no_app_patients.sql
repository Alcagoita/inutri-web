-- INU-50: patients without the app, optional email and the first consult date (model change in INU-49).
-- docs/modelo-de-dados.md in inutri: "patients" and "Patient app status".

-- A new patient starts without the app; the professional invites her later, if ever.
alter table public.patients alter column status set default 'no_app';

-- Email is optional until she is invited. Still unique when set.
alter table public.patients alter column email drop not null;
alter table public.patients
  add constraint patients_email_when_using_app check (status not in ('invited', 'active') or email is not null),
  add constraint patients_no_app_has_no_account check (
    status <> 'no_app' or (auth_user_id is null and invited_at is null and activated_at is null));

-- The date of the consult where she was registered (today by default, editable). The feedback weeks count from it
-- (INU-54). Patients already there get the date they were created.
alter table public.patients add column first_consult_date date;
update public.patients set first_consult_date = (created_at at time zone 'Europe/Lisbon')::date;
alter table public.patients
  alter column first_consult_date set default current_date,
  alter column first_consult_date set not null;

-- Only an invited patient can be claimed by email. A no_app patient is never claimed or activated, even when the
-- email matches: she must be invited first. Otherwise unchanged from INU-15.
create or replace function public.start_patient_session() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_patient public.patients%rowtype;
begin
  if v_uid is null then
    return 'none';
  end if;

  select * into v_patient from public.patients where auth_user_id = v_uid;

  if not found then
    -- Only an email the user has proven (invite or recovery code) can claim an invited patient.
    select lower(email) into v_email from auth.users where id = v_uid and email_confirmed_at is not null;
    if v_email is null then
      return 'none';
    end if;
    select * into v_patient from public.patients
      where lower(email) = v_email and auth_user_id is null and status in ('invited', 'deactivated')
      for update;
    if not found then
      return 'none';
    end if;
  end if;

  if v_patient.status = 'deactivated' then
    return 'deactivated';
  end if;

  if v_patient.status = 'no_app' then
    return 'none';
  end if;

  if v_patient.status = 'invited' then
    update public.patients
      set auth_user_id = v_uid,
          status = 'active',
          activated_at = coalesce(activated_at, now())
      where id = v_patient.id;
  end if;

  return 'active';
end;
$$;

revoke all on function public.start_patient_session() from public, anon;
grant execute on function public.start_patient_session() to authenticated;
