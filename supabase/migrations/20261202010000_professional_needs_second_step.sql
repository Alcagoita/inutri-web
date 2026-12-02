-- INU-6: the professional side needs the login's second step (authenticator app, aal2),
-- done less than 7 days ago (the website session length). Patients' rules do not change.
-- docs/modelo-de-dados.md in inutri, "Access rules" (INU-45).

-- True when this session's second step (TOTP) is done and less than 7 days old.
create function public.has_second_step() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    and exists (
      select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as step
      where step ->> 'method' = 'totp'
        and (step ->> 'timestamp')::bigint > extract(epoch from now() - interval '7 days')
    );
$$;

-- Whether this account is a professional, second step or not. The website uses it right after the
-- password, to refuse other accounts before asking for an authenticator app. Reveals nothing else.
create function public.is_professional_account() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals where id = auth.uid());
$$;

-- Every professional rule goes through these two helpers or the two policies below.
create or replace function public.is_professional() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_second_step() and exists (select 1 from public.professionals where id = auth.uid());
$$;

create or replace function public.owns_patient(p_patient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_second_step()
    and exists (select 1 from public.patients where id = p_patient and professional_id = auth.uid());
$$;

revoke all on function public.has_second_step(), public.is_professional_account() from public, anon;
grant execute on function public.has_second_step(), public.is_professional_account() to authenticated;

drop policy professional_reads_self on public.professionals;
create policy professional_reads_self on public.professionals
  for select to authenticated using (id = auth.uid() and public.has_second_step());

drop policy professional_manages_patients on public.patients;
create policy professional_manages_patients on public.patients
  for all to authenticated
  using (professional_id = auth.uid() and public.has_second_step())
  with check (professional_id = auth.uid() and public.has_second_step());
