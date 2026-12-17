-- INU-23: made-up foods for the local and test databases. Never real patient data.
-- Values are illustrative, not from the INSA table (its licence is still to confirm).
insert into public.foods (name, section, food_group, source, kcal, protein_g, carbs_g, fat_g, fibre_g) values
  ('Iogurte natural', 'laticinios', 'laticinios', 'manual', 60, 4.0, 5.0, 2.5, 0),
  ('Flocos de aveia', 'cereais', 'cereais_tuberculos', 'manual', 380, 13.0, 60.0, 7.0, 10.0),
  ('Maçã', 'fruta', 'fruta', 'manual', 52, 0.3, 12.0, 0.2, 2.4),
  ('Peito de frango grelhado', 'carne_peixe_ovos', 'proteina', 'manual', 165, 31.0, 0, 3.6, 0),
  ('Arroz agulha cozido', 'cereais', 'cereais_tuberculos', 'manual', 130, 2.7, 28.0, 0.3, 0.4),
  ('Brócolos cozidos', 'legumes', 'horticolas', 'manual', 35, 2.4, 4.0, 0.4, 3.3),
  ('Grão-de-bico cozido', 'leguminosas', 'leguminosas', 'manual', 139, 7.0, 20.0, 2.4, 6.0),
  ('Azeite', 'gorduras', 'gorduras', 'manual', 884, 0, 0, 100.0, 0),
  ('Pão de mistura', 'cereais', 'cereais_tuberculos', 'manual', 250, 8.0, 48.0, 2.0, 5.0),
  ('Ovo cozido', 'carne_peixe_ovos', 'proteina', 'manual', 155, 13.0, 1.1, 11.0, 0);
