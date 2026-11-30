-- INU-23: first version of the data model.
-- Source of truth: docs/modelo-de-dados.md. Change that file first, in its own pull request.
-- Health data (GDPR special category): every table has row-level security; anon gets nothing.

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.patient_status as enum ('invited', 'active', 'deactivated');
create type public.mass_display as enum ('kg', 'percent');
create type public.food_section as enum (
  'fruta', 'legumes', 'cereais', 'laticinios', 'carne_peixe_ovos',
  'leguminosas', 'gorduras', 'bebidas', 'outros');
create type public.food_source as enum ('insa', 'edited', 'manual');
create type public.supermarket as enum (
  'continente', 'pingo_doce', 'lidl', 'aldi', 'mercadona', 'intermarche');
create type public.product_status as enum ('linked', 'pending');
create type public.plan_version_status as enum ('draft', 'published');
create type public.measurement_kind as enum ('weight', 'waist', 'hip', 'fat_mass', 'muscle_mass');
create type public.measurement_unit as enum ('kg', 'cm', 'percent');
create type public.recorded_by as enum ('professional', 'patient');
create type public.measurement_status as enum ('confirmed', 'pending');
create type public.data_request_kind as enum ('export', 'delete');

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.professionals (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id),
  auth_user_id uuid unique references auth.users (id) on delete set null,
  name text not null,
  email text not null unique,
  on_glp1 boolean not null default false,
  status public.patient_status not null default 'invited',
  invited_at timestamptz,
  activated_at timestamptz,
  deactivated_at timestamptz,
  feedback_weekday smallint not null default 0 check (feedback_weekday between 0 and 6),
  fat_mass_display public.mass_display not null default 'kg',
  muscle_mass_display public.mass_display not null default 'kg',
  next_consult_date date,
  created_at timestamptz not null default now()
);
create index on public.patients (professional_id);

-- ---------------------------------------------------------------------------
-- Private clinical record (professional only)
-- ---------------------------------------------------------------------------
create table public.clinical_records (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  birth_date date,
  profession text,
  phone text,
  height_cm numeric(5, 1),
  doctor text,
  history text,
  usual_medication text,
  allergies text,
  lab_results text,
  habits text,
  weight_history text,
  goals text,
  created_at timestamptz not null default now()
);

create table public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  consult_date date not null,
  text text not null,
  created_at timestamptz not null default now()
);
create index on public.clinical_notes (patient_id, consult_date desc);

create table public.clinical_attachments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  name text not null,
  storage_path text not null,
  created_at timestamptz not null default now()
);
create index on public.clinical_attachments (patient_id);

-- ---------------------------------------------------------------------------
-- Foods and products
-- ---------------------------------------------------------------------------
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  section public.food_section not null default 'outros',
  source public.food_source not null default 'manual',
  insa_code text unique,
  kcal numeric(7, 2) not null check (kcal >= 0),
  protein_g numeric(6, 2) not null default 0 check (protein_g >= 0),
  carbs_g numeric(6, 2) not null default 0 check (carbs_g >= 0),
  fat_g numeric(6, 2) not null default 0 check (fat_g >= 0),
  fibre_g numeric(6, 2) not null default 0 check (fibre_g >= 0),
  created_at timestamptz not null default now()
);

create table public.food_supermarkets (
  food_id uuid not null references public.foods (id) on delete cascade,
  supermarket public.supermarket not null,
  primary key (food_id, supermarket)
);

create table public.products (
  barcode text primary key check (barcode ~ '^[0-9]{6,14}$'),
  name text,
  food_id uuid references public.foods (id) on delete set null,
  status public.product_status not null default 'pending',
  linked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'linked') = (food_id is not null))
);

create table public.product_scans (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  barcode text not null check (barcode ~ '^[0-9]{6,14}$'),
  scanned_at timestamptz not null default now()
);
create index on public.product_scans (patient_id);

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  medication_weekday smallint check (medication_weekday between 0 and 6),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  -- Plans of one patient never overlap.
  exclude using gist (patient_id with =, daterange(start_date, end_date, '[]') with &&)
);

create table public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete cascade,
  version integer not null check (version > 0),
  status public.plan_version_status not null default 'draft',
  note_to_patient text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (plan_id, version),
  check ((status = 'published') = (published_at is not null))
);

create table public.plan_meals (
  id uuid primary key default gen_random_uuid(),
  plan_version_id uuid not null references public.plan_versions (id) on delete cascade,
  name text not null,
  position smallint not null default 0
);
create index on public.plan_meals (plan_version_id);

create table public.plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_meal_id uuid not null references public.plan_meals (id) on delete cascade,
  food_id uuid not null references public.foods (id),
  grams numeric(7, 1) not null check (grams > 0)
);
create index on public.plan_items (plan_meal_id);

-- ---------------------------------------------------------------------------
-- Measurements and doses
-- ---------------------------------------------------------------------------
create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  measured_on date not null,
  kind public.measurement_kind not null,
  value numeric(6, 1) not null check (value > 0),
  unit public.measurement_unit not null,
  recorded_by public.recorded_by not null,
  status public.measurement_status not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  check (
    (kind = 'weight' and unit = 'kg')
    or (kind in ('waist', 'hip') and unit = 'cm')
    or (kind in ('fat_mass', 'muscle_mass') and unit in ('kg', 'percent'))
  ),
  check (unit <> 'percent' or value <= 100)
);
create index on public.measurements (patient_id, measured_on);

create table public.doses (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  taken_on date not null,
  medication text not null,
  dose_mg numeric(5, 2) not null check (dose_mg > 0),
  created_at timestamptz not null default now()
);
create index on public.doses (patient_id, taken_on);

-- ---------------------------------------------------------------------------
-- Weekly feedback
-- ---------------------------------------------------------------------------
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  week_start date not null,
  week_end date not null,
  on_glp1 boolean not null,
  answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  read_at timestamptz,
  reply text,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  unique (patient_id, week_start),
  check (week_end = week_start + 6),
  check ((reply is null) = (replied_at is null))
);

-- ---------------------------------------------------------------------------
-- Documents, consent and requests
-- ---------------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  name text not null,
  storage_path text not null,
  uploaded_at timestamptz not null default now(),
  seen_at timestamptz
);
create index on public.documents (patient_id);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  text_version text not null,
  accepted_at timestamptz not null default now()
);
create index on public.consents (patient_id);

create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  kind public.data_request_kind not null,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index on public.data_requests (patient_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer, so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------
create function public.is_professional() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.professionals where id = auth.uid());
$$;

create function public.my_patient_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.patients where auth_user_id = auth.uid() and status <> 'deactivated';
$$;

create function public.owns_patient(p_patient uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.patients where id = p_patient and professional_id = auth.uid());
$$;

create function public.plan_patient(p_plan uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select patient_id from public.plans where id = p_plan;
$$;

create function public.version_patient(p_version uuid, p_published_only boolean) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.patient_id from public.plan_versions v join public.plans p on p.id = v.plan_id
  where v.id = p_version and (not p_published_only or v.status = 'published');
$$;

create function public.meal_patient(p_meal uuid, p_published_only boolean) returns uuid
language sql stable security definer set search_path = '' as $$
  select public.version_patient(m.plan_version_id, p_published_only) from public.plan_meals m where m.id = p_meal;
$$;

revoke all on function public.is_professional(), public.my_patient_id(), public.owns_patient(uuid),
  public.plan_patient(uuid), public.version_patient(uuid, boolean), public.meal_patient(uuid, boolean)
  from public, anon;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.professionals enable row level security;
alter table public.patients enable row level security;
alter table public.clinical_records enable row level security;
alter table public.clinical_notes enable row level security;
alter table public.clinical_attachments enable row level security;
alter table public.foods enable row level security;
alter table public.food_supermarkets enable row level security;
alter table public.products enable row level security;
alter table public.product_scans enable row level security;
alter table public.plans enable row level security;
alter table public.plan_versions enable row level security;
alter table public.plan_meals enable row level security;
alter table public.plan_items enable row level security;
alter table public.measurements enable row level security;
alter table public.doses enable row level security;
alter table public.feedback enable row level security;
alter table public.documents enable row level security;
alter table public.consents enable row level security;
alter table public.data_requests enable row level security;

-- Nobody signed out reads or writes anything.
revoke all on all tables in schema public from anon;

-- professionals: each professional reads her own row. Rows are created by an admin.
create policy professional_reads_self on public.professionals
  for select to authenticated using (id = auth.uid());

-- patients
create policy professional_manages_patients on public.patients
  for all to authenticated
  using (professional_id = auth.uid()) with check (professional_id = auth.uid());
create policy patient_reads_self on public.patients
  for select to authenticated using (auth_user_id = auth.uid() and status <> 'deactivated');

-- clinical record: professional only, never the patient.
create policy professional_manages_clinical_records on public.clinical_records
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy professional_manages_clinical_notes on public.clinical_notes
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy professional_manages_clinical_attachments on public.clinical_attachments
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));

-- foods and supermarkets: every signed-in user reads; only professionals write.
create policy signed_in_reads_foods on public.foods for select to authenticated using (true);
create policy professional_writes_foods on public.foods
  for all to authenticated using (public.is_professional()) with check (public.is_professional());
create policy signed_in_reads_food_supermarkets on public.food_supermarkets for select to authenticated using (true);
create policy professional_writes_food_supermarkets on public.food_supermarkets
  for all to authenticated using (public.is_professional()) with check (public.is_professional());

-- products: every signed-in user reads; only professionals write (patients create pending ones by scanning).
create policy signed_in_reads_products on public.products for select to authenticated using (true);
create policy professional_writes_products on public.products
  for all to authenticated using (public.is_professional()) with check (public.is_professional());

-- product scans
create policy patient_adds_scans on public.product_scans
  for insert to authenticated with check (patient_id = public.my_patient_id());
create policy patient_reads_own_scans on public.product_scans
  for select to authenticated using (patient_id = public.my_patient_id());
create policy professional_reads_scans on public.product_scans
  for select to authenticated using (public.owns_patient(patient_id));

-- plans and their parts: professional manages; patient reads published versions only.
create policy professional_manages_plans on public.plans
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy patient_reads_plans on public.plans
  for select to authenticated using (patient_id = public.my_patient_id());

create policy professional_manages_plan_versions on public.plan_versions
  for all to authenticated
  using (public.owns_patient(public.plan_patient(plan_id)))
  with check (public.owns_patient(public.plan_patient(plan_id)));
create policy patient_reads_published_versions on public.plan_versions
  for select to authenticated
  using (status = 'published' and public.plan_patient(plan_id) = public.my_patient_id());

create policy professional_manages_plan_meals on public.plan_meals
  for all to authenticated
  using (public.owns_patient(public.version_patient(plan_version_id, false)))
  with check (public.owns_patient(public.version_patient(plan_version_id, false)));
create policy patient_reads_published_meals on public.plan_meals
  for select to authenticated using (public.version_patient(plan_version_id, true) = public.my_patient_id());

create policy professional_manages_plan_items on public.plan_items
  for all to authenticated
  using (public.owns_patient(public.meal_patient(plan_meal_id, false)))
  with check (public.owns_patient(public.meal_patient(plan_meal_id, false)));
create policy patient_reads_published_items on public.plan_items
  for select to authenticated using (public.meal_patient(plan_meal_id, true) = public.my_patient_id());

-- measurements: professional manages; patient reads hers and adds pending ones.
create policy professional_manages_measurements on public.measurements
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy patient_reads_measurements on public.measurements
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_adds_pending_measurements on public.measurements
  for insert to authenticated
  with check (patient_id = public.my_patient_id() and recorded_by = 'patient'
              and status = 'pending' and confirmed_at is null);

-- doses: recorded only by the professional; the patient reads them.
create policy professional_manages_doses on public.doses
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy patient_reads_doses on public.doses
  for select to authenticated using (patient_id = public.my_patient_id());

-- feedback: patient writes hers until the week closes; professional reads, marks read and replies.
create policy professional_manages_feedback on public.feedback
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy patient_reads_feedback on public.feedback
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_adds_feedback on public.feedback
  for insert to authenticated
  with check (patient_id = public.my_patient_id() and week_end >= current_date
              and reply is null and read_at is null);
create policy patient_edits_open_feedback on public.feedback
  for update to authenticated
  using (patient_id = public.my_patient_id() and week_end >= current_date)
  with check (patient_id = public.my_patient_id() and week_end >= current_date);

-- documents: professional manages; patient reads and marks as seen.
create policy professional_manages_documents on public.documents
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy patient_reads_documents on public.documents
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_marks_documents_seen on public.documents
  for update to authenticated
  using (patient_id = public.my_patient_id()) with check (patient_id = public.my_patient_id());

-- consents and data requests: patient adds and reads hers; professional reads (and handles requests).
create policy patient_adds_consent on public.consents
  for insert to authenticated with check (patient_id = public.my_patient_id());
create policy patient_reads_consents on public.consents
  for select to authenticated using (patient_id = public.my_patient_id());
create policy professional_reads_consents on public.consents
  for select to authenticated using (public.owns_patient(patient_id));

create policy patient_adds_data_request on public.data_requests
  for insert to authenticated with check (patient_id = public.my_patient_id() and handled_at is null);
create policy patient_reads_data_requests on public.data_requests
  for select to authenticated using (patient_id = public.my_patient_id());
create policy professional_manages_data_requests on public.data_requests
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));

-- ---------------------------------------------------------------------------
-- Guards on what a patient may change in a row she can update
-- ---------------------------------------------------------------------------
create function public.guard_patient_feedback_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.owns_patient(old.patient_id)
     and (new.reply is distinct from old.reply or new.replied_at is distinct from old.replied_at
          or new.read_at is distinct from old.read_at or new.patient_id is distinct from old.patient_id
          or new.week_start is distinct from old.week_start or new.on_glp1 is distinct from old.on_glp1) then
    raise exception 'A patient can only change her answers.';
  end if;
  return new;
end $$;
create trigger guard_patient_feedback_update before update on public.feedback
  for each row execute function public.guard_patient_feedback_update();

create function public.guard_patient_document_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.owns_patient(old.patient_id)
     and (row(new.patient_id, new.name, new.storage_path, new.uploaded_at)
          is distinct from row(old.patient_id, old.name, old.storage_path, old.uploaded_at)) then
    raise exception 'A patient can only mark a document as seen.';
  end if;
  return new;
end $$;
create trigger guard_patient_document_update before update on public.documents
  for each row execute function public.guard_patient_document_update();

-- An unknown barcode scanned by a patient becomes a pending product for the professional to link.
create function public.add_pending_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.products (barcode, status) values (new.barcode, 'pending')
  on conflict (barcode) do nothing;
  return new;
end $$;
create trigger add_pending_product after insert on public.product_scans
  for each row execute function public.add_pending_product();

-- ---------------------------------------------------------------------------
-- Shared rules: plan totals and feedback states
-- ---------------------------------------------------------------------------
-- Totals per meal (plan_meal_id set) and per day (plan_meal_id null). Energy share uses 4/4/9 kcal per gram.
create view public.plan_version_totals with (security_invoker = true) as
select
  m.plan_version_id,
  m.id as plan_meal_id,
  round(sum(f.kcal * i.grams / 100), 1) as kcal,
  round(sum(f.protein_g * i.grams / 100), 1) as protein_g,
  round(sum(f.carbs_g * i.grams / 100), 1) as carbs_g,
  round(sum(f.fat_g * i.grams / 100), 1) as fat_g,
  round(sum(f.fibre_g * i.grams / 100), 1) as fibre_g,
  round(100 * sum(f.protein_g * i.grams / 100) * 4 / nullif(sum(f.kcal * i.grams / 100), 0), 0) as protein_pct,
  round(100 * sum(f.carbs_g * i.grams / 100) * 4 / nullif(sum(f.kcal * i.grams / 100), 0), 0) as carbs_pct,
  round(100 * sum(f.fat_g * i.grams / 100) * 9 / nullif(sum(f.kcal * i.grams / 100), 0), 0) as fat_pct
from public.plan_meals m
join public.plan_items i on i.plan_meal_id = m.id
join public.foods f on f.id = i.food_id
group by grouping sets ((m.plan_version_id, m.id), (m.plan_version_id));

-- State of one feedback answer: 'correu_bem', 'a_construir', 'ficou_para_a_proxima', or null (no state).
-- Question keys follow docs/decisoes.md ("Perguntas do feedback semanal").
create function public.feedback_state(p_question text, p_value text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  days int;
begin
  if p_value is null then
    return null;
  end if;
  -- Answers counted in days out of 7.
  if p_question in ('agua_dias', 'atividade_dias', 'adesao_dias', 'proteina_dias', 'fora_plano_dias') then
    days := p_value::int;
    if days < 0 or days > 7 then
      raise exception 'Days must be between 0 and 7.';
    end if;
    if p_question = 'fora_plano_dias' then
      days := 7 - days; -- fewer days outside the plan is better
    end if;
    return case when days >= 5 then 'correu_bem' when days >= 3 then 'a_construir' else 'ficou_para_a_proxima' end;
  end if;
  -- Three-option answers, best / middle / worst.
  return case p_question
    when 'energia' then case p_value when 'boa' then 'correu_bem' when 'media' then 'a_construir' when 'baixa' then 'ficou_para_a_proxima' end
    when 'sono' then case p_value when 'bem' then 'correu_bem' when 'razoavel' then 'a_construir' when 'mal' then 'ficou_para_a_proxima' end
    when 'stress' then case p_value when 'nunca' then 'correu_bem' when 'as_vezes' then 'a_construir' when 'varias_vezes' then 'ficou_para_a_proxima' end
    -- 'fome' (baixo / equilibrado / alto) has no state until an owner decides which end is "worse".
    else null
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Storage: private buckets; files live under "<patient_id>/<file>"
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('documents', 'documents', false),
  ('clinical', 'clinical', false)
on conflict (id) do nothing;

create policy professional_manages_document_files on storage.objects
  for all to authenticated
  using (bucket_id = 'documents' and public.owns_patient(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'documents' and public.owns_patient(((storage.foldername(name))[1])::uuid));
create policy patient_reads_document_files on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1])::uuid = public.my_patient_id());
create policy professional_manages_clinical_files on storage.objects
  for all to authenticated
  using (bucket_id = 'clinical' and public.owns_patient(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'clinical' and public.owns_patient(((storage.foldername(name))[1])::uuid));
