-- INU-67: the patient's physical activity level (INU-65, INU-66).
-- docs/modelo-de-dados.md in inutri, "patients" and "Access rules".

create type public.activity_level as enum ('sedentary', 'moderate', 'intense');

-- Optional and empty by default. Written only by the professional (professional_manages_patients, with aal2),
-- for every app status; the patient reads her own row (patient_reads_self) and has no rule to write it.
alter table public.patients add column activity_level public.activity_level;
