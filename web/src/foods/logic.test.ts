import { filterFoods, planInsaImport } from './filter'
import { emptyForm, formFromFood, sourceAfterEdit, supermarketsLabel, validateForm } from './form'
import { formatNumber, normalize, toNumber, type Food } from './model'

// Made-up foods for tests.
function food(over: Partial<Food> = {}): Food {
  return {
    id: over.name ?? 'id-1',
    name: 'Maçã',
    section: 'fruta',
    source: 'insa',
    insa_code: '100',
    kcal: 52,
    protein_g: 0.3,
    carbs_g: 12,
    fat_g: 0.2,
    fibre_g: 2.4,
    supermarkets: [],
    ...over,
  }
}

describe('model helpers', () => {
  it('normalizes text for search', () => {
    expect(normalize('  Pão   de MISTURA ')).toBe('pao de mistura')
    expect(normalize('Energia\r\n[kcal]')).toBe('energia [kcal]')
  })

  it('reads numbers with a comma or a dot, and nothing else', () => {
    expect(toNumber('12,5')).toBe(12.5)
    expect(toNumber(' 3.25 ')).toBe(3.25)
    expect(toNumber(7)).toBe(7)
    expect(toNumber(',5')).toBe(0.5)
    expect(toNumber('')).toBeNull()
    expect(toNumber('12g')).toBeNull()
    expect(toNumber('1,2,3')).toBeNull()
    expect(toNumber(null)).toBeNull()
    expect(toNumber(Number.NaN)).toBeNull()
  })

  it('formats numbers the pt-PT way', () => {
    expect(formatNumber(12.5)).toBe('12,5')
    expect(formatNumber(0.589)).toBe('0,59')
    expect(formatNumber(176)).toBe('176')
  })
})

describe('validateForm', () => {
  const filled = { ...emptyForm(), name: '  Frutos   vermelhos ', section: 'fruta' as const, kcal: '50', protein_g: '1', carbs_g: '10,5', fat_g: '', fibre_g: '4' }

  it('returns a clean food, with empty values as 0', () => {
    expect(validateForm(filled)).toEqual({
      errors: null,
      draft: { name: 'Frutos vermelhos', section: 'fruta', kcal: 50, protein_g: 1, carbs_g: 10.5, fat_g: 0, fibre_g: 4 },
    })
  })

  it('needs a name and the energy', () => {
    const result = validateForm({ ...filled, name: ' ', kcal: '' })
    expect(result.errors).toEqual({ name: 'Escreva o nome do alimento.', kcal: 'Escreva a energia por 100 g.' })
  })

  it('refuses text, negative values and values above 100 g', () => {
    const result = validateForm({ ...filled, protein_g: 'muito', fat_g: '-1', carbs_g: '101', kcal: '1001' })
    expect(result.errors).toEqual({
      protein_g: 'Escreva um número, por exemplo 12,5.',
      fat_g: 'Não pode ser negativo.',
      carbs_g: 'No máximo 100 por 100 g.',
      kcal: 'No máximo 1000 por 100 g.',
    })
  })

  it('round-trips a food through the form', () => {
    const f = food({ supermarkets: ['lidl'] })
    const form = formFromFood(f)
    expect(form.protein_g).toBe('0,3')
    expect(validateForm(form).draft).toEqual({ name: f.name, section: f.section, kcal: 52, protein_g: 0.3, carbs_g: 12, fat_g: 0.2, fibre_g: 2.4 })
  })
})

describe('sourceAfterEdit', () => {
  const f = food()
  const draft = { name: f.name, section: f.section, kcal: f.kcal, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g, fibre_g: f.fibre_g }

  it('keeps an INSA food as INSA when nothing changed (only supermarkets)', () => {
    expect(sourceAfterEdit(f, draft)).toBe('insa')
  })

  it('makes an INSA food "edited" when the name, section or a value changes', () => {
    expect(sourceAfterEdit(f, { ...draft, kcal: 53 })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, section: 'outros' })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, name: 'Maçã reineta' })).toBe('edited')
  })

  it('keeps edited and manual foods as they are', () => {
    expect(sourceAfterEdit(food({ source: 'manual' }), { ...draft, kcal: 1 })).toBe('manual')
    expect(sourceAfterEdit(food({ source: 'edited' }), draft)).toBe('edited')
  })
})

describe('supermarketsLabel', () => {
  it('says Todos, a dash, or the names in a fixed order', () => {
    expect(supermarketsLabel([])).toBe('—')
    expect(supermarketsLabel(['intermarche', 'continente'])).toBe('Continente, Intermarché')
    expect(supermarketsLabel(['continente', 'pingo_doce', 'lidl', 'aldi', 'mercadona', 'intermarche'])).toBe('Todos')
  })
})

describe('filterFoods', () => {
  const foods = [
    food({ id: '1', name: 'Pão de mistura', section: 'cereais', source: 'manual', insa_code: null }),
    food({ id: '2', name: 'Maçã', section: 'fruta', source: 'insa' }),
    food({ id: '3', name: 'Maçã assada', section: 'fruta', source: 'edited', insa_code: '101' }),
    food({ id: '4', name: 'Arroz cozido', section: 'cereais', source: 'insa', insa_code: '102' }),
  ]
  const all = { query: '', source: 'all' as const, section: 'all' as const }
  const names = (list: Food[]) => list.map((f) => f.name)

  it('sorts by name and shows everything by default', () => {
    expect(names(filterFoods(foods, all))).toEqual(['Arroz cozido', 'Maçã', 'Maçã assada', 'Pão de mistura'])
  })

  it('searches every word, without accents or case', () => {
    expect(names(filterFoods(foods, { ...all, query: 'maca' }))).toEqual(['Maçã', 'Maçã assada'])
    expect(names(filterFoods(foods, { ...all, query: 'ASSADA maçã' }))).toEqual(['Maçã assada'])
    expect(names(filterFoods(foods, { ...all, query: 'pao' }))).toEqual(['Pão de mistura'])
  })

  it('filters by origin and section together', () => {
    expect(names(filterFoods(foods, { ...all, source: 'insa' }))).toEqual(['Arroz cozido', 'Maçã'])
    expect(names(filterFoods(foods, { ...all, source: 'insa', section: 'cereais' }))).toEqual(['Arroz cozido'])
    expect(names(filterFoods(foods, { ...all, source: 'edited' }))).toEqual(['Maçã assada'])
  })
})

describe('planInsaImport', () => {
  it('writes new and untouched INSA foods, and keeps the edited ones', () => {
    const incoming = ['100', '101', '102', '103'].map((code) => ({ ...food(), insa_code: code }))
    const existing = [
      { insa_code: '100', source: 'insa' as const },
      { insa_code: '101', source: 'edited' as const },
      { insa_code: null, source: 'manual' as const },
    ]
    const plan = planInsaImport(incoming, existing)
    expect(plan.write.map((f) => f.insa_code)).toEqual(['100', '102', '103'])
    expect(plan.keptEdited).toBe(1)
  })
})
