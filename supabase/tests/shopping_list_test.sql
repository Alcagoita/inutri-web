-- INU-111: food groups, the plan's shopping list and supermarkets per product (INU-110). Made-up data only.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'prof.a@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'prof.b@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'joana.r@exemplo.pt', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'rita.m@exemplo.pt', now());
insert into public.professionals (id, name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Prof A', 'prof.a@exemplo.pt'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prof B', 'prof.b@exemplo.pt');

-- Joana and Rita: both in the app, both patients of Prof A. Eva: no app.
insert into public.patients (id, professional_id, name, email, status, auth_user_id, activated_at) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Joana Reis', 'joana.r@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c1', now()),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Rita Matos', 'rita.m@exemplo.pt', 'active',
   '00000000-0000-0000-0000-0000000000c2', now()),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'Eva Lopes', null, 'no_app', null, null);

insert into public.plans (id, patient_id, start_date, end_date) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '2026-12-01', '2026-12-31'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000003', '2026-12-01', '2026-12-31');
insert into public.plan_versions (id, plan_id, version) values
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 1),
  ('31000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 1);

create function pg_temp.as_user(p_sub text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'aal', p_aal,
    'amr', case when p_aal = 'aal2'
                then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                else json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)) end
  )::text, true);
$$;

-- ---------------------------------------------------------------------------
-- Food groups
-- ---------------------------------------------------------------------------
select results_eq(
  $$select s::text, public.insa_food_group(s, '1')::text from unnest(enum_range(null::public.food_section)) s$$,
  $$values ('fruta', 'fruta'), ('legumes', 'horticolas'), ('cereais', 'cereais_tuberculos'),
           ('laticinios', 'laticinios'), ('carne_peixe_ovos', 'proteina'), ('leguminosas', 'leguminosas'),
           ('gorduras', 'gorduras'), ('bebidas', 'bebidas'), ('outros', 'outros')$$,
  'every section has its food group');
select is(
  (select array_agg(distinct public.insa_food_group('legumes', code))
   from unnest(array['585', '586', '587', '588', '593', '594', '471', '1900000058', '1900000059']) code),
  array['cereais_tuberculos']::public.food_group[],
  'potatoes and the other INSA tubers are in legumes but belong to cereais_tuberculos');
select results_eq(
  $$select public.insa_food_group('outros', '240007')::text, public.insa_food_group('outros', '250025')::text,
           public.insa_food_group('outros', '545')::text, public.insa_food_group('leguminosas', '2120000008')::text$$,
  $$values ('laticinios', 'laticinios', 'proteina', 'gorduras')$$,
  'plant-based drinks and yoghurts, tofu, and tahini go to the groups chosen in the review');
select is(public.insa_food_group('outros', '586'), 'outros',
          'a tuber the professional moved to another section follows her section');

insert into public.foods (id, name, section, source, insa_code, food_group, kcal) values
  ('20000000-0000-0000-0000-000000000001', 'Maçã (inventado)', 'fruta', 'insa', 'teste-1', null, 52),
  ('20000000-0000-0000-0000-000000000002', 'Pera (inventado)', 'fruta', 'edited', 'teste-2', null, 57),
  ('20000000-0000-0000-0000-000000000003', 'Frango (inventado)', 'carne_peixe_ovos', 'insa', 'teste-3', null, 165),
  ('20000000-0000-0000-0000-000000000004', 'Azeite (inventado)', 'gorduras', 'insa', 'teste-4', null, 884),
  ('20000000-0000-0000-0000-000000000005', 'Por classificar (inventado)', 'outros', 'manual', null, null, 100),
  ('20000000-0000-0000-0000-000000000006', 'Bebida de aveia (inventado)', 'outros', 'insa', 'teste-6', 'bebidas', 45);
select is_empty(
  $$select 1 from public.foods where source in ('insa', 'edited') and food_group is null$$,
  'an INSA food always has a group, also when the import does not send it');
select is((select food_group from public.foods where id = '20000000-0000-0000-0000-000000000005'), null,
          'a food added by hand without a group stays to classify');
select is((select food_group from public.foods where id = '20000000-0000-0000-0000-000000000006'), 'bebidas',
          'a group that was chosen is never replaced');

-- ---------------------------------------------------------------------------
-- A draft follows the calculations
-- ---------------------------------------------------------------------------
select results_eq(
  $$select public.grams_text(g) from unnest(array[300, 12.5, 999.9, 1000, 2100, 1225]::numeric[]) g$$,
  $$values ('300 g'), ('12,5 g'), ('999,9 g'), ('1 kg'), ('2,1 kg'), ('1,23 kg')$$,
  'grams, or kg from 1000 g, with a decimal comma');

insert into public.plan_meals (id, plan_version_id, name, position) values
  ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'Almoço', 0),
  ('32000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'Lanche', 1);
insert into public.plan_items (plan_meal_id, food_id, grams) values
  ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 120),
  ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 12.5),
  ('32000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 150),
  ('32000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 150),
  ('32000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000005', 80);

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select results_eq(
  $$select food_group::text, quantity_text, patient_text, position::int, edited
    from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
  $$values ('proteina', '120 g por dia, 840 g na semana', null::text, 0, false),
           ('fruta', '300 g por dia, 2,1 kg na semana', null, 2, false),
           ('gorduras', '12,5 g por dia, 87,5 g na semana', null, 6, false)$$,
  'the list adds up the grams of each group, per day and for the week, and leaves out foods without a group');

-- ---------------------------------------------------------------------------
-- The professional writes the list
-- ---------------------------------------------------------------------------
select lives_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, quantity_text, patient_text, position, edited) values
      ('31000000-0000-0000-0000-000000000001', 'fruta', '2 peças por dia, 14 na semana', 'maçã, pera, kiwi… à tua escolha', 2, true),
      ('31000000-0000-0000-0000-000000000001', 'laticinios', '1 por dia', null, 1, true)$$,
  'the professional edits a group, and adds one that has no food in the calculations');
select lives_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'proteina', 7),
      ('31000000-0000-0000-0000-000000000001', 'bebidas', 8)$$,
  'she moves groups without editing them');
select lives_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, quantity_text, position, edited) values
      ('31000000-0000-0000-0000-000000000003', 'fruta', '3 peças por dia', 2, true)$$,
  'she writes the list of a patient without the app too');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, quantity_text, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', '10 g', 8)$$,
  '42501', null, 'a group that is not edited has no quantity written by hand');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, patient_text, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', 'texto', 8)$$,
  '23514', null, 'nor a text for the patient');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'fruta', 3)$$,
  '23505', null, 'each group appears once in a version');

-- The calculations change: the edited group stays, the others follow.
delete from public.plan_items where food_id in
  ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002');
update public.plan_items set grams = 150 where food_id = '20000000-0000-0000-0000-000000000003';
select results_eq(
  $$select food_group::text, quantity_text, patient_text, position::int, edited
    from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
  $$values ('laticinios', '1 por dia', null::text, 1, true),
           ('fruta', '2 peças por dia, 14 na semana', 'maçã, pera, kiwi… à tua escolha', 2, true),
           ('gorduras', '12,5 g por dia, 87,5 g na semana', null, 6, false),
           ('proteina', '150 g por dia, 1,05 kg na semana', null, 7, false)$$,
  'an edited group stays even without its foods; a moved one follows the calculations in its new place');

-- "Atualizar a partir dos cálculos"
select lives_ok(
  $$update public.plan_shopping_groups set edited = false, quantity_text = null, patient_text = null
    where plan_version_id = '31000000-0000-0000-0000-000000000001' and food_group = 'laticinios'$$,
  'she sets a group back to the calculations');
select is_empty(
  $$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000001') where food_group = 'laticinios'$$,
  'without foods in the calculations, it leaves the list');

-- The patient reads nothing of a draft.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select is_empty($$select 1 from public.plan_shopping_groups$$, 'the patient reads no row of a draft');
select is_empty($$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
                'nor its list');
select is_empty($$select 1 from public.plan_shopping_draft('31000000-0000-0000-0000-000000000001')$$,
                'nor through the draft function');

-- Neither does another professional, nor the professional without the second step.
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
select is_empty($$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
                'another professional does not read the list');
select is_empty($$select 1 from public.plan_shopping_groups$$, 'nor its rows');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', 8)$$,
  '42501', null, 'and does not write it');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select is_empty($$select 1 from public.plan_shopping_groups$$, 'aal1: the professional reads no row');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', 8)$$,
  '42501', null, 'aal1: nor writes one');

-- ---------------------------------------------------------------------------
-- Publishing fixes the list
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$update public.plan_versions set status = 'published', published_at = now()
    where id = '31000000-0000-0000-0000-000000000001'$$,
  'the professional publishes the plan');
select results_eq(
  $$select food_group::text, quantity_text, position::int, edited from public.plan_shopping_groups
    where plan_version_id = '31000000-0000-0000-0000-000000000001' order by position$$,
  $$values ('fruta', '2 peças por dia, 14 na semana', 2, true),
           ('gorduras', '12,5 g por dia, 87,5 g na semana', 6, false),
           ('proteina', '150 g por dia, 1,05 kg na semana', 7, false)$$,
  'publishing stores the groups that follow the calculations and drops the ones without foods');

-- Nothing changes it afterwards.
select lives_ok(
  $$update public.foods set food_group = 'outros' where id = '20000000-0000-0000-0000-000000000003'$$,
  'the professional corrects the group of a food');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', 8)$$,
  '42501', null, 'she adds no group to a published list');
update public.plan_shopping_groups set quantity_text = 'Mudado', edited = true
  where plan_version_id = '31000000-0000-0000-0000-000000000001';
delete from public.plan_shopping_groups where plan_version_id = '31000000-0000-0000-0000-000000000001';
select results_eq(
  $$select food_group::text, quantity_text from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
  $$values ('fruta', '2 peças por dia, 14 na semana'), ('gorduras', '12,5 g por dia, 87,5 g na semana'),
           ('proteina', '150 g por dia, 1,05 kg na semana')$$,
  'a published list never changes');

-- A version published before this table existed has no list.
reset role;
insert into public.plan_versions (id, plan_id, version, status, published_at) values
  ('31000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000001', 2, 'published', now());
insert into public.plan_meals (id, plan_version_id, name, position) values
  ('32000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000004', 'Almoço', 0);
insert into public.plan_items (plan_meal_id, food_id, grams) values
  ('32000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 100);
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select is_empty($$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000004')$$,
                'a version published without a list has none');

-- ---------------------------------------------------------------------------
-- The patient reads only the list of her published versions, and writes nothing
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select results_eq(
  $$select food_group::text, quantity_text, patient_text
    from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$,
  $$values ('fruta', '2 peças por dia, 14 na semana', 'maçã, pera, kiwi… à tua escolha'),
           ('gorduras', '12,5 g por dia, 87,5 g na semana', null::text),
           ('proteina', '150 g por dia, 1,05 kg na semana', null)$$,
  'the patient reads the list of her published version');
select is((select count(*)::int from public.plan_shopping_groups), 3, 'and only those rows');
select is_empty($$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000003')$$,
                'not the list of another patient');
select throws_ok(
  $$insert into public.plan_shopping_groups (plan_version_id, food_group, position) values
      ('31000000-0000-0000-0000-000000000001', 'outros', 8)$$,
  '42501', null, 'the patient adds no group');
update public.plan_shopping_groups set quantity_text = 'Mudado', edited = true;
delete from public.plan_shopping_groups;
reset role;
select is(
  (select count(*)::int from public.plan_shopping_groups
   where plan_version_id = '31000000-0000-0000-0000-000000000001' and quantity_text <> 'Mudado'),
  3, 'the patient changes and deletes no group');

set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2', 'aal1');
select is_empty($$select 1 from public.plan_shopping_groups$$, 'another patient reads no row');
select is_empty($$select 1 from public.plan_shopping_list('31000000-0000-0000-0000-000000000001')$$, 'nor the list');

-- ---------------------------------------------------------------------------
-- Supermarkets per product: only the professional marks them
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok(
  $$insert into public.products (barcode, name, food_id, status, linked_at) values
      ('5600000000001', 'Maçã embalada (inventado)', '20000000-0000-0000-0000-000000000001', 'linked', now())$$,
  'the professional links a product');
select lives_ok(
  $$insert into public.product_supermarkets (barcode, supermarket) values
      ('5600000000001', 'lidl'), ('5600000000001', 'auchan')$$,
  'and marks the supermarkets where it is found');
select throws_ok(
  $$insert into public.product_supermarkets (barcode, supermarket) values ('5600000000001', 'lidl')$$,
  '23505', null, 'each supermarket once');
select throws_ok(
  $$insert into public.product_supermarkets (barcode, supermarket) values ('5600000000999', 'lidl')$$,
  '23503', null, 'only for products that exist');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'aal1');
select is((select count(*)::int from public.product_supermarkets), 2, 'the patient reads the supermarkets of a product');
select throws_ok(
  $$insert into public.product_supermarkets (barcode, supermarket) values ('5600000000001', 'aldi')$$,
  '42501', null, 'the patient marks none');
delete from public.product_supermarkets;
select is((select count(*)::int from public.product_supermarkets), 2, 'nor removes any');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select throws_ok(
  $$insert into public.product_supermarkets (barcode, supermarket) values ('5600000000001', 'aldi')$$,
  '42501', null, 'aal1: the professional marks none');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select lives_ok($$delete from public.product_supermarkets where supermarket = 'auchan'$$, 'she removes a mark');
select results_eq($$select supermarket::text from public.product_supermarkets$$, $$values ('lidl')$$, 'and only that one');

-- Deleting a draft takes its list along.
select lives_ok($$delete from public.plan_versions where id = '31000000-0000-0000-0000-000000000003'$$,
                'she deletes a draft');
reset role;
select is_empty($$select 1 from public.plan_shopping_groups where plan_version_id = '31000000-0000-0000-0000-000000000003'$$,
                'and its shopping list goes with it');

select * from finish();
rollback;
