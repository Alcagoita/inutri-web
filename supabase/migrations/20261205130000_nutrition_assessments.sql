-- INU-77: sex in the clinical record and the saved nutrition-needs calculations (INU-76).
-- docs/modelo-de-dados.md in inutri, "Private clinical record" and "Access rules"; formulas in docs/decisoes.md (INU-76).

create type public.sex as enum ('female', 'male');
create type public.nutrition_objective as enum ('lose', 'maintain', 'gain');

-- Optional. Private like the rest of the record: used only by the formulas and the waist risk.
alter table public.clinical_records add column sex public.sex;

-- Each calculation of the "Necessidades" tab, with the data it used and the targets the professional chose.
-- BMI, waist risk, basal metabolism, energy and water needs, ideal and adjusted weight and macronutrient grams
-- are worked out by the website from these values. A saved calculation never changes: no update rule.
create table public.nutrition_assessments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  assessed_on date not null default current_date,
  weight_kg numeric(5, 1) not null check (weight_kg > 0),
  height_cm numeric(5, 1) not null check (height_cm > 0),
  sex public.sex not null,
  age_years integer not null check (age_years > 0),
  waist_cm numeric(5, 1) check (waist_cm > 0),
  activity_factor numeric(4, 3) not null check (activity_factor between 1 and 2.5),
  objective public.nutrition_objective not null,
  glp1 boolean not null default false,
  target_kcal integer not null check (target_kcal > 0),
  protein_pct numeric(4, 1) not null check (protein_pct between 0 and 100),
  carbs_pct numeric(4, 1) not null check (carbs_pct between 0 and 100),
  fat_pct numeric(4, 1) not null check (fat_pct between 0 and 100),
  created_at timestamptz not null default now(),
  constraint nutrition_assessments_pct_total check (protein_pct + carbs_pct + fat_pct = 100)
);
create index on public.nutrition_assessments (patient_id, assessed_on);

alter table public.nutrition_assessments enable row level security;

-- Only the patient's professional, with the second step (owns_patient), for every app status.
-- She saves, reads and deletes a calculation saved by mistake; there is no rule to change one.
-- The patient has no rule at all: she never reads or writes it.
create policy professional_reads_nutrition_assessments on public.nutrition_assessments
  for select to authenticated using (public.owns_patient(patient_id));
create policy professional_saves_nutrition_assessments on public.nutrition_assessments
  for insert to authenticated with check (public.owns_patient(patient_id));
create policy professional_deletes_nutrition_assessments on public.nutrition_assessments
  for delete to authenticated using (public.owns_patient(patient_id));

-- Data API privileges (INU-47): row-level security above decides the rows; anon gets nothing.
grant select, insert, update, delete on public.nutrition_assessments to authenticated;
grant all on public.nutrition_assessments to service_role;
revoke all on public.nutrition_assessments from anon;
