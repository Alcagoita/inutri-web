-- INU-15: the patient's account goes from invited to active when she chooses her password in the app,
-- and the app learns whether the signed-in account may use it.
-- docs/modelo-de-dados.md in inutri, "Access rules" (INU-46).

-- Called by the app after every sign-in and after the patient chooses her password.
-- Finds the patient linked to this session, or (still unlinked) the one invited with this session's
-- verified email. An invited patient becomes active and is linked to this auth user.
-- Returns only the account state: 'active', 'deactivated' or 'none' (not a patient).
create function public.start_patient_session() returns text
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
      where lower(email) = v_email and auth_user_id is null
      for update;
    if not found then
      return 'none';
    end if;
  end if;

  if v_patient.status = 'deactivated' then
    return 'deactivated';
  end if;

  if v_patient.status = 'invited' or v_patient.auth_user_id is null then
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
