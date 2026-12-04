-- INU-58: consent in the app, by email, or manual (only for a patient without an email).
-- docs/modelo-de-dados.md in inutri, "Documents, consent and requests" and "Access rules" (INU-56, INU-57).

-- ---------------------------------------------------------------------------
-- consents: how the patient gave consent
-- ---------------------------------------------------------------------------
create type public.consent_method as enum ('app', 'email', 'manual');

-- Consents already in the test project were all given in the app.
alter table public.consents
  add column method public.consent_method not null default 'app',
  add column recorded_by public.recorded_by not null default 'patient',
  add column document_path text;
alter table public.consents alter column method drop default, alter column recorded_by drop default;

-- app and email <=> recorded by the patient; manual <=> recorded by the professional;
-- a signed document only with manual, in the patient's folder of the private bucket `clinical`.
alter table public.consents add constraint consents_method_coherent check (
  (method in ('app', 'email') and recorded_by = 'patient' and document_path is null)
  or (method = 'manual' and recorded_by = 'professional'
      and (document_path is null or document_path like patient_id::text || '/%'))
);

-- When the consent was given is set by the server for `app` and `email`, so nobody backdates or future-dates it.
-- A `manual` consent keeps the date the professional records (the paper may have been signed days before), but never
-- a date in the future.
create function public.consents_set_accepted_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.method in ('app', 'email') then
    new.accepted_at := now();
  elsif new.accepted_at > now() then
    raise exception 'A consent cannot be dated in the future.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger consents_set_accepted_at before insert on public.consents
  for each row execute function public.consents_set_accepted_at();

-- ---------------------------------------------------------------------------
-- consent_requests: consent asked by email; only the token's hash is kept
-- ---------------------------------------------------------------------------
create table public.consent_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  text_version text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  check (expires_at > sent_at)
);
create index on public.consent_requests (patient_id);
alter table public.consent_requests enable row level security;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.patient_has_email(p_patient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.patients where id = p_patient and email is not null and btrim(email) <> '');
$$;

-- The signed document of a manual consent, for the professional who owns the patient only.
-- document_path is not granted to the API roles, so the patient can never read it.
create function public.consent_document_path(p_consent uuid) returns text
language sql stable security definer set search_path = '' as $$
  select c.document_path from public.consents c where c.id = p_consent and public.owns_patient(c.patient_id);
$$;

revoke all on function public.patient_has_email(uuid), public.consent_document_path(uuid) from public, anon;
grant execute on function public.patient_has_email(uuid), public.consent_document_path(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------
-- The patient adds only consents given in the app.
drop policy patient_adds_consent on public.consents;
create policy patient_adds_app_consent on public.consents
  for insert to authenticated
  with check (patient_id = public.my_patient_id() and method = 'app' and recorded_by = 'patient' and document_path is null);

-- The professional records a manual consent, only for her own patient without an email (aal2 via owns_patient).
create policy professional_adds_manual_consent on public.consents
  for insert to authenticated
  with check (public.owns_patient(patient_id) and method = 'manual' and recorded_by = 'professional'
              and not public.patient_has_email(patient_id));
-- No update or delete policy: a consent is never changed or deleted.

-- Requests: the professional reads hers (for every app status) and asks by email only for a patient with an email.
create policy professional_reads_consent_requests on public.consent_requests
  for select to authenticated using (public.owns_patient(patient_id));
create policy professional_adds_consent_request on public.consent_requests
  for insert to authenticated
  with check (public.owns_patient(patient_id) and public.patient_has_email(patient_id) and used_at is null);
-- The patient never reads requests: no policy for her.

-- Column privileges: nobody reads a token's hash, and the API never shows document_path.
revoke select, insert, update, delete on public.consents from authenticated;
grant select (id, patient_id, text_version, accepted_at, method, recorded_by) on public.consents to authenticated;
grant insert (patient_id, text_version, accepted_at, method, recorded_by, document_path) on public.consents to authenticated;

revoke all on public.consent_requests from anon, authenticated;
grant select (id, patient_id, text_version, sent_at, expires_at, used_at) on public.consent_requests to authenticated;
grant insert (patient_id, text_version, token_hash, expires_at) on public.consent_requests to authenticated;
grant all on public.consent_requests to service_role;

-- ---------------------------------------------------------------------------
-- Accepting by email: the consent page has no login; the server calls this with the link's token.
-- ---------------------------------------------------------------------------
-- Hashes the token, finds an unused request that has not expired, writes the `email` consent and marks
-- the request used, in one step. Returns only whether it worked; gives no access to any table.
create function public.accept_consent(p_token text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.consent_requests%rowtype;
begin
  if p_token is null or length(p_token) < 32 then
    return false;
  end if;

  select * into v_request from public.consent_requests
    where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
      and used_at is null
      and expires_at > now()
    for update;
  if not found then
    return false;
  end if;

  insert into public.consents (patient_id, text_version, method, recorded_by)
    values (v_request.patient_id, v_request.text_version, 'email', 'patient');
  update public.consent_requests set used_at = now() where id = v_request.id;
  return true;
end;
$$;

revoke all on function public.accept_consent(text) from public, anon, authenticated;
grant execute on function public.accept_consent(text) to service_role;
