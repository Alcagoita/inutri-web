-- INU-111: food groups, the plan's shopping list and supermarkets per product.
-- docs/modelo-de-dados.md in inutri, "Food groups", "Shopping list" and "Access rules" (INU-110).

-- The order is also the default order of the shopping list.
create type public.food_group as enum (
  'proteina', 'laticinios', 'fruta', 'horticolas', 'cereais_tuberculos',
  'leguminosas', 'gorduras', 'bebidas', 'outros');

-- ---------------------------------------------------------------------------
-- foods.food_group (takes the place of section, which stays until the website stops reading it, INU-112)
-- ---------------------------------------------------------------------------
alter table public.foods add column food_group public.food_group;
comment on column public.foods.food_group is
  'Null = not classified yet (only foods added by hand). Takes the place of section (INU-110).';

-- The group of an INSA food. The import (web/src/foods/insa.ts) works section out from the INSA groups, and the
-- professional may have corrected it, so each section gives its group, except these foods, told apart by their INSA code (v7.1):
-- - the INSA group "Raízes amiláceas ou tubérculos e seus produtos, plantas sacarinas", which the import put in
--   legumes together with "Produtos hortícolas e derivados";
-- - plant-based drinks and yoghurts, meat substitutes, and processed nuts and seeds, where a shopper looks for them
--   (Inês Nascimento, review of INU-111).
create function public.insa_food_group(p_section public.food_section, p_insa_code text) returns public.food_group
language sql immutable set search_path = '' as $$
  select case
    when p_section = 'legumes' and p_insa_code in (
      '585',         -- Batata crua
      '586',         -- Batata cozida
      '587',         -- Batata assada no forno
      '588',         -- Batata assada com pele, sem sal (só a polpa)
      '593',         -- Batata doce crua
      '594',         -- Batata doce assada
      '471',         -- Farinha de pau (mandioca)
      '1900000058',  -- Mandioca crua
      '1900000059'   -- Inhame cru
    ) then 'cereais_tuberculos'
    when p_section = 'outros' and p_insa_code in (
      '542',         -- Bebida vegetal à base de soja natural, sem açúcar e sem sal (alternativa ao leite)
      '543',         -- Bebida vegetal à base de soja com açúcar, com cálcio, sal e aromas (alternativa ao leite)
      '544',         -- Bebida vegetal à base de soja com açúcar, sal e aromas (alternativa ao leite)
      '240005',      -- Bebida vegetal à base de soja (alternativa ao leite)
      '240006',      -- Bebida vegetal à base de arroz (alternativa ao leite)
      '240007',      -- Bebida vegetal à base de aveia (alternativa ao leite)
      '240008',      -- Bebida vegetal à base de aveia, 0% de açúcar (alternativa ao leite)
      '240009',      -- Bebida vegetal à base de aveia, com açúcares adicionados (alternativa ao leite)
      '250001',      -- Bebida vegetal à base de amêndoa, 0% açúcares (alternativa ao leite)
      '250002',      -- Bebida vegetal à base de amêndoa (alternativa ao leite)
      '250003',      -- Bebida vegetal à base de amêndoa, com aroma a chocolate (alternativa ao leite)
      '250025',      -- Alternativa vegetal ao iogurte à base de coco, sem açúcar
      '2122000001'   -- Alternativa vegetal ao iogurte à base de soja
    ) then 'laticinios'
    when p_section = 'outros' and p_insa_code in (
      '545',         -- Tofu simples
      '546',         -- Tofu frito com azeite
      '547',         -- Tofu frito com óleo de milho
      '2122000004',  -- Seitan
      '2122000007'   -- Salsicha de soja
    ) then 'proteina'
    when p_section = 'leguminosas' and p_insa_code in (
      '643',         -- Coco seco, ralado
      '707',         -- Castanha pilada
      '2120000008'   -- Tahini
    ) then 'gorduras'
    when p_section = 'carne_peixe_ovos' then 'proteina'
    when p_section = 'laticinios' then 'laticinios'
    when p_section = 'fruta' then 'fruta'
    when p_section = 'legumes' then 'horticolas'
    when p_section = 'cereais' then 'cereais_tuberculos'
    when p_section = 'leguminosas' then 'leguminosas'
    when p_section = 'gorduras' then 'gorduras'
    when p_section = 'bebidas' then 'bebidas'
    else 'outros'
  end::public.food_group;
$$;

update public.foods set food_group = public.insa_food_group(section, insa_code) where source in ('insa', 'edited');

-- An INSA food always has a group, also when it is imported after this migration. The professional's own choice is
-- never replaced. Goes away with section, once the import writes the group itself (INU-112).
create function public.fill_insa_food_group() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.food_group := public.insa_food_group(new.section, new.insa_code);
  return new;
end;
$$;
create trigger fill_insa_food_group before insert or update on public.foods
  for each row when (new.source in ('insa', 'edited') and new.food_group is null)
  execute function public.fill_insa_food_group();

-- Foods added by hand stay null ("por classificar") until the professional picks a group.

-- ---------------------------------------------------------------------------
-- product_supermarkets: like food_supermarkets, for products with a barcode
-- ---------------------------------------------------------------------------
create table public.product_supermarkets (
  barcode text not null references public.products (barcode) on update cascade on delete cascade,
  supermarket public.supermarket not null,
  primary key (barcode, supermarket)
);
alter table public.product_supermarkets enable row level security;
create policy signed_in_reads_product_supermarkets on public.product_supermarkets
  for select to authenticated using (true);
create policy professional_writes_product_supermarkets on public.product_supermarkets
  for all to authenticated using (public.is_professional()) with check (public.is_professional());

-- ---------------------------------------------------------------------------
-- plan_shopping_groups: the shopping list of a plan version, one row per group
-- ---------------------------------------------------------------------------
create table public.plan_shopping_groups (
  id uuid primary key default gen_random_uuid(),
  plan_version_id uuid not null references public.plan_versions (id) on delete cascade,
  food_group public.food_group not null,
  quantity_text text,
  patient_text text,
  position smallint not null,
  -- false: the group follows the calculations. In a draft it then has no texts; publishing writes the quantity.
  edited boolean not null default false,
  unique (plan_version_id, food_group),
  check (edited or patient_text is null)
);
alter table public.plan_shopping_groups enable row level security;

-- The patient of a version, only while it is a draft.
create function public.draft_version_patient(p_version uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.patient_id from public.plan_versions v join public.plans p on p.id = v.plan_id
  where v.id = p_version and v.status = 'draft';
$$;

-- The professional reads every version and writes only drafts; a group that is not edited has no quantity of hers.
create policy professional_reads_shopping_groups on public.plan_shopping_groups
  for select to authenticated using (public.owns_patient(public.version_patient(plan_version_id, false)));
create policy professional_adds_shopping_groups on public.plan_shopping_groups
  for insert to authenticated
  with check (public.owns_patient(public.draft_version_patient(plan_version_id))
              and (edited or quantity_text is null));
create policy professional_edits_shopping_groups on public.plan_shopping_groups
  for update to authenticated
  using (public.owns_patient(public.draft_version_patient(plan_version_id)))
  with check (public.owns_patient(public.draft_version_patient(plan_version_id))
              and (edited or quantity_text is null));
create policy professional_deletes_shopping_groups on public.plan_shopping_groups
  for delete to authenticated using (public.owns_patient(public.draft_version_patient(plan_version_id)));
create policy patient_reads_published_shopping_groups on public.plan_shopping_groups
  for select to authenticated using (public.version_patient(plan_version_id, true) = public.my_patient_id());

-- ---------------------------------------------------------------------------
-- The list
-- ---------------------------------------------------------------------------
-- "300 g", "12,5 g", and from 1000 g in kg with at most two decimals: "2,1 kg".
create function public.grams_text(p_grams numeric) returns text
language sql immutable set search_path = '' as $$
  select replace(case when p_grams >= 1000 then trim_scale(round(p_grams / 1000, 2))::text || ' kg'
                      else trim_scale(round(p_grams, 1))::text || ' g' end, '.', ',');
$$;

-- The list as the draft has it: edited groups as she wrote them, the others from the calculations (a typical day,
-- times 7 for the week). Foods without a group are left out. Runs with the caller's rights (row-level security).
create function public.plan_shopping_draft(p_version uuid)
returns table (food_group public.food_group, quantity_text text, patient_text text, "position" smallint, edited boolean)
language sql stable set search_path = '' as $$
  with calculated as (
    select f.food_group, sum(i.grams) as grams
    from public.plan_meals m
    join public.plan_items i on i.plan_meal_id = m.id
    join public.foods f on f.id = i.food_id
    where m.plan_version_id = p_version and f.food_group is not null
    group by f.food_group
  ), saved as (
    select g.* from public.plan_shopping_groups g where g.plan_version_id = p_version
  )
  select
    coalesce(s.food_group, c.food_group),
    case when s.edited then s.quantity_text
         else public.grams_text(c.grams) || ' por dia, ' || public.grams_text(c.grams * 7) || ' na semana' end,
    s.patient_text,
    -- The order of the type, from 0, unless she moved the group.
    coalesce(s.position, array_position(enum_range(null::public.food_group), c.food_group) - 1)::smallint,
    coalesce(s.edited, false)
  from calculated c
  full join saved s on s.food_group = c.food_group
  where s.edited or c.food_group is not null;
$$;

-- The whole list of a version, in order: what the website and the app show. A published list is only what was
-- stored when it was published; versions published before this migration have none.
create function public.plan_shopping_list(p_version uuid)
returns table (food_group public.food_group, quantity_text text, patient_text text, "position" smallint, edited boolean)
language sql stable set search_path = '' as $$
  select l.* from (
    select d.* from public.plan_versions v cross join lateral public.plan_shopping_draft(v.id) d
    where v.id = p_version and v.status = 'draft'
    union all
    select g.food_group, g.quantity_text, g.patient_text, g.position, g.edited
    from public.plan_versions v join public.plan_shopping_groups g on g.plan_version_id = v.id
    where v.id = p_version and v.status = 'published'
  ) l
  order by l.position, l.food_group;
$$;

-- Publishing stores the groups that still follow the calculations, so the list never changes afterwards.
create function public.publish_plan_shopping_list() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.plan_shopping_groups (plan_version_id, food_group, quantity_text, position)
  select new.id, d.food_group, d.quantity_text, d.position
  from public.plan_shopping_draft(new.id) d
  where not d.edited
  on conflict (plan_version_id, food_group) do update set quantity_text = excluded.quantity_text;

  -- A group she only moved, whose foods left the plan, is not in the list.
  delete from public.plan_shopping_groups g
  where g.plan_version_id = new.id and not g.edited
    and not exists (select 1 from public.plan_shopping_draft(new.id) d where d.food_group = g.food_group);
  return new;
end;
$$;

create trigger publish_plan_shopping_list after update of status on public.plan_versions
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function public.publish_plan_shopping_list();

-- ---------------------------------------------------------------------------
-- Data API privileges (INU-47): anon gets nothing
-- ---------------------------------------------------------------------------
revoke all on public.product_supermarkets, public.plan_shopping_groups from anon, authenticated;
grant select, insert, update, delete on public.product_supermarkets, public.plan_shopping_groups to authenticated;
grant all on public.product_supermarkets, public.plan_shopping_groups to service_role;

revoke all on function public.insa_food_group(public.food_section, text), public.fill_insa_food_group(),
  public.draft_version_patient(uuid), public.grams_text(numeric),
  public.plan_shopping_draft(uuid), public.plan_shopping_list(uuid), public.publish_plan_shopping_list()
  from public, anon, authenticated;
grant execute on function public.insa_food_group(public.food_section, text),
  public.draft_version_patient(uuid), public.grams_text(numeric),
  public.plan_shopping_draft(uuid), public.plan_shopping_list(uuid)
  to authenticated, service_role;
