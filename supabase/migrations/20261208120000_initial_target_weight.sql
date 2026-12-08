-- INU-87: the patient's initial and target weight on the clinical record (INU-86).
-- docs/modelo-de-dados.md in inutri, "clinical_records" and "Access rules". INU-86 defines no micronutrient targets.

-- Optional, in kg, between 20 and 400 when set. Part of the private clinical record: only her professional
-- reads and writes them (professional_manages_clinical_records, with aal2), for every app status; the patient never does.
alter table public.clinical_records
  add column initial_weight_kg numeric(5, 1)
    constraint clinical_records_initial_weight_kg_range check (initial_weight_kg between 20 and 400),
  add column target_weight_kg numeric(5, 1)
    constraint clinical_records_target_weight_kg_range check (target_weight_kg between 20 and 400);
