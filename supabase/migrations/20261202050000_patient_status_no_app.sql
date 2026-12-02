-- INU-50: a patient can exist without the app (INU-48, docs/modelo-de-dados.md in inutri, "Patient app status").
-- The new enum value is added on its own: PostgreSQL only lets later migrations use it.
alter type public.patient_status add value if not exists 'no_app' before 'invited';
