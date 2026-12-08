-- INU-90: goals set at each consult (INU-89).
-- docs/modelo-de-dados.md in inutri, "consult_goals" and "Access rules" (Consult goals).

-- The brand's three review states: Correu bem, A construir, Ficou para a próxima. Never red, never a fail.
create type public.goal_review as enum ('went_well', 'building', 'next_time');

-- One row per goal per consult. Keeping a reviewed goal for the new consult adds a new row with the
-- new consult_date, so the history of each consult stays as it was.
create table public.consult_goals (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  consult_date date not null,
  text text not null check (btrim(text) <> ''),
  position integer not null,
  review public.goal_review,
  reviewed_on date,
  created_at timestamptz not null default now(),
  -- Empty until reviewed; set together.
  constraint consult_goals_review_with_date check ((review is null) = (reviewed_on is null))
);
create index on public.consult_goals (patient_id, consult_date, position);

alter table public.consult_goals enable row level security;

-- The patient's professional, with the second step (owns_patient), for every app status including no_app:
-- creates, reviews, reorders and deletes.
create policy professional_manages_consult_goals on public.consult_goals
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));

-- The patient reads only her own goals and never writes them.
create policy patient_reads_own_consult_goals on public.consult_goals
  for select to authenticated using (patient_id = public.my_patient_id());

-- Data API privileges (INU-47): row-level security above decides the rows; anon gets nothing.
grant select, insert, update, delete on public.consult_goals to authenticated;
grant all on public.consult_goals to service_role;
revoke all on public.consult_goals from anon;
