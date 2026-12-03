-- INU-63: the professional's library of support documents, and the documents each patient gets (INU-61, INU-62).
-- docs/modelo-de-dados.md in inutri, "Documents, consent and requests", "Access rules" and "Storage".
-- Each file exists once in the library; ticking it for a patient adds a patient_documents row, unticking deletes it.
-- Works for every app status, including no_app. Replaces the per-patient documents table.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.library_documents (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  storage_path text not null unique,
  uploaded_at timestamptz not null default now(),
  -- Set when the file is replaced: the app shows "Atualizado" to patients who saw it before.
  updated_at timestamptz
);
create index on public.library_documents (professional_id);

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  -- Removing a document from the library removes it from every patient who has it.
  library_document_id uuid not null references public.library_documents (id) on delete cascade,
  shared_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (patient_id, library_document_id)
);
create index on public.patient_documents (library_document_id);

alter table public.library_documents enable row level security;
alter table public.patient_documents enable row level security;

-- ---------------------------------------------------------------------------
-- Test rows of the old table move to the new ones (made-up data only), then it goes.
-- ---------------------------------------------------------------------------
insert into public.library_documents (id, professional_id, name, storage_path, uploaded_at)
select d.id, p.professional_id, d.name, d.storage_path, d.uploaded_at
from public.documents d join public.patients p on p.id = d.patient_id;

insert into public.patient_documents (patient_id, library_document_id, shared_at, seen_at)
select d.patient_id, d.id, d.uploaded_at, d.seen_at from public.documents d;

drop policy professional_manages_documents on public.documents;
drop policy patient_reads_documents on public.documents;
drop policy patient_marks_documents_seen on public.documents;
drop trigger guard_patient_document_update on public.documents;
drop function public.guard_patient_document_update();
drop table public.documents;

-- ---------------------------------------------------------------------------
-- Helpers for the rules (security definer, so a rule on one table can look at the other)
-- ---------------------------------------------------------------------------
-- A library document of this professional, with the login's second step.
create function public.owns_library_document(p_document uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_second_step()
    and exists (select 1 from public.library_documents where id = p_document and professional_id = auth.uid());
$$;

-- A library document ticked for the signed-in patient.
create function public.patient_has_document(p_document uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.patient_documents
    where library_document_id = p_document and patient_id = public.my_patient_id()
  );
$$;

-- A file of the documents bucket that belongs to one of the professional's library documents.
create function public.owns_library_file(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_second_step()
    and exists (select 1 from public.library_documents where storage_path = p_path and professional_id = auth.uid());
$$;

-- A file of the documents bucket ticked for the signed-in patient (only while the row exists).
create function public.patient_has_file(p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.library_documents l
    join public.patient_documents pd on pd.library_document_id = l.id
    where l.storage_path = p_path and pd.patient_id = public.my_patient_id()
  );
$$;

revoke all on function public.owns_library_document(uuid), public.patient_has_document(uuid),
  public.owns_library_file(text), public.patient_has_file(text) from public, anon;
grant execute on function public.owns_library_document(uuid), public.patient_has_document(uuid),
  public.owns_library_file(text), public.patient_has_file(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------
-- library_documents: the professional reads and writes her own; a patient reads only the ones ticked for her,
-- never the whole library.
create policy professional_manages_library on public.library_documents
  for all to authenticated
  using (professional_id = auth.uid() and public.has_second_step())
  with check (professional_id = auth.uid() and public.is_professional());
create policy patient_reads_her_library_documents on public.library_documents
  for select to authenticated using (public.patient_has_document(id));

-- patient_documents: the professional links only her own patient to her own library document, in any app status;
-- the patient reads hers and marks them as seen.
create policy professional_manages_patient_documents on public.patient_documents
  for all to authenticated
  using (public.owns_patient(patient_id))
  with check (public.owns_patient(patient_id) and public.owns_library_document(library_document_id));
create policy patient_reads_her_documents on public.patient_documents
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_marks_documents_seen on public.patient_documents
  for update to authenticated
  using (patient_id = public.my_patient_id()) with check (patient_id = public.my_patient_id());

-- A patient changes only seen_at of her own rows.
create function public.guard_patient_document_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.owns_patient(old.patient_id)
     and (row(new.patient_id, new.library_document_id, new.shared_at)
          is distinct from row(old.patient_id, old.library_document_id, old.shared_at)) then
    raise exception 'A patient can only mark a document as seen.';
  end if;
  return new;
end $$;
create trigger guard_patient_document_update before update on public.patient_documents
  for each row execute function public.guard_patient_document_update();

-- Data API privileges (INU-47): row-level security above decides the rows; anon gets nothing.
grant select, insert, update, delete on public.library_documents, public.patient_documents to authenticated;
grant all on public.library_documents, public.patient_documents to service_role;
revoke all on public.library_documents, public.patient_documents from anon;

-- ---------------------------------------------------------------------------
-- Storage, bucket documents: library files live under "<professional_id>/<file>".
-- The professional writes in her own folder and reads her library's files; a patient reads only
-- the files ticked for her. Bucket clinical does not change.
-- ---------------------------------------------------------------------------
drop policy professional_manages_document_files on storage.objects;
drop policy patient_reads_document_files on storage.objects;

create policy professional_manages_document_files on storage.objects
  for all to authenticated
  using (bucket_id = 'documents' and public.is_professional()
         and ((storage.foldername(name))[1] = auth.uid()::text or public.owns_library_file(name)))
  with check (bucket_id = 'documents' and public.is_professional()
              and (storage.foldername(name))[1] = auth.uid()::text);
create policy patient_reads_document_files on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and public.patient_has_file(name));
