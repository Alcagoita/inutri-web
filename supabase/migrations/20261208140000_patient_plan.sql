-- INU-81: the patient plan in each meal, and the professional's contacts for the plan PDF.
-- docs/modelo-de-dados.md in inutri, "Plans", "Patient plan" and "Access rules" (INU-79, INU-80).

-- ---------------------------------------------------------------------------
-- professionals: licence number and phone, for the footer of the plan PDF
-- ---------------------------------------------------------------------------
alter table public.professionals
  add column license_number text,
  add column phone text;

-- She fills them in her own profile (second step needed, like every professional rule).
create policy professional_updates_own_contacts on public.professionals
  for update to authenticated
  using (id = auth.uid() and public.has_second_step())
  with check (id = auth.uid() and public.has_second_step());

-- Only the two contacts can change from the API; name and email stay as the admin created them.
revoke update on public.professionals from authenticated;
grant update (license_number, phone) on public.professionals to authenticated;

-- ---------------------------------------------------------------------------
-- plan_meals: the patient plan (time, text, show_nutrition) and the values stored at publishing
-- ---------------------------------------------------------------------------
alter table public.plan_meals
  add column "time" time,
  -- null: the meal still follows the calculations.
  add column patient_text text,
  add column show_nutrition boolean not null default true,
  -- Written only when the version is published (see publish_plan_meal_values), null in a draft.
  add column kcal numeric(7, 1),
  add column protein_g numeric(7, 1),
  add column carbs_g numeric(7, 1),
  add column fat_g numeric(7, 1),
  add column insa_source boolean;

-- Column privileges: nobody writes the stored values by hand, and the API never reads them straight from
-- plan_meals (the patient would see them with show_nutrition false). They are read through plan_meal_values.
revoke select, insert, update on public.plan_meals from authenticated;
grant select (id, plan_version_id, name, position, "time", patient_text, show_nutrition)
  on public.plan_meals to authenticated;
grant insert (id, plan_version_id, name, position, "time", patient_text, show_nutrition)
  on public.plan_meals to authenticated;
grant update (name, position, "time", patient_text, show_nutrition) on public.plan_meals to authenticated;
-- delete stays granted; the row policies decide who deletes (only the professional).

-- ---------------------------------------------------------------------------
-- Stored values: copied from plan_version_totals when a version goes from draft to published
-- ---------------------------------------------------------------------------
create function public.publish_plan_meal_values() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.plan_meals m set
    kcal = v.kcal,
    protein_g = v.protein_g,
    carbs_g = v.carbs_g,
    fat_g = v.fat_g,
    insa_source = v.insa_source
  from (
    select meal.id,
           t.kcal, t.protein_g, t.carbs_g, t.fat_g,
           exists (select 1 from public.plan_items i join public.foods f on f.id = i.food_id
                   where i.plan_meal_id = meal.id and f.source in ('insa', 'edited')) as insa_source
    from public.plan_meals meal
    left join public.plan_version_totals t on t.plan_meal_id = meal.id
    where meal.plan_version_id = new.id
  ) v
  where m.id = v.id;
  return new;
end;
$$;
revoke all on function public.publish_plan_meal_values() from public, anon, authenticated;

create trigger publish_plan_meal_values after update of status on public.plan_versions
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function public.publish_plan_meal_values();

-- ---------------------------------------------------------------------------
-- Reading the stored values
-- ---------------------------------------------------------------------------
-- Runs with the owner's rights (not security_invoker) because the API roles cannot select the value columns
-- of plan_meals; the where clause is the access rule: the professional reads the values of her own patients'
-- meals; the patient reads them only in her published versions and only when show_nutrition is true.
create view public.plan_meal_values as
select m.id as plan_meal_id, m.plan_version_id, m.kcal, m.protein_g, m.carbs_g, m.fat_g, m.insa_source
from public.plan_meals m
where public.owns_patient(public.version_patient(m.plan_version_id, false))
   or (m.show_nutrition and public.version_patient(m.plan_version_id, true) = public.my_patient_id());

revoke all on public.plan_meal_values from public, anon, authenticated;
grant select on public.plan_meal_values to authenticated;
grant all on public.plan_meal_values to service_role;
