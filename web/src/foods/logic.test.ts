import { filterFoods, planInsaImport } from './filter'
import { emptyForm, formFromFood, sourceAfterEdit, supermarketsLabel, validateForm } from './form'
import { formatNumber, normalize, SUPERMARKETS, toNumber, type Food, type FoodDraft } from './model'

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
    sugars_g: 10.4,
    fat_g: 0.2,
    saturated_fat_g: null,
    fibre_g: 2.4,
    calcium_mg: 6,
    supermarkets: [],
    ...over,
  }
}

function draftOf(f: Food): FoodDraft {
  const { name, section, kcal, protein_g, carbs_g, sugars_g, fat_g, saturated_fat_g, fibre_g, calcium_mg } = f
  return { name, section, kcal, protein_g, carbs_g, sugars_g, fat_g, saturated_fat_g, fibre_g, calcium_mg }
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

  it('formats numbers the pt-PT way, and unknown values as a dash', () => {
    expect(formatNumber(12.5)).toBe('12,5')
    expect(formatNumber(0.589)).toBe('0,59')
    expect(formatNumber(176)).toBe('176')
    expect(formatNumber(null)).toBe('—')
  })

  it('lists the seven supermarkets, Auchan included', () => {
    expect(SUPERMARKETS).toEqual(['continente', 'pingo_doce', 'lidl', 'aldi', 'mercadona', 'auchan', 'intermarche'])
  })
})

describe('validateForm', () => {
  const filled = {
    ...emptyForm(),
    name: '  Frutos   vermelhos ',
    section: 'fruta' as const,
    kcal: '50',
    protein_g: '1',
    carbs_g: '10,5',
    sugars_g: '7',
    fibre_g: '4',
    calcium_mg: '22,5',
  }

  it('returns a clean food: empty main values are 0, empty sugars, saturated fat and calcium stay unknown', () => {
    expect(validateForm(filled)).toEqual({
      errors: null,
      draft: {
        name: 'Frutos vermelhos',
        section: 'fruta',
        kcal: 50,
        protein_g: 1,
        carbs_g: 10.5,
        sugars_g: 7,
        fat_g: 0,
        saturated_fat_g: null,
        fibre_g: 4,
        calcium_mg: 22.5,
      },
    })
  })

  it('needs a name and the energy', () => {
    const result = validateForm({ ...filled, name: ' ', kcal: '' })
    expect(result.errors).toEqual({ name: 'Escreva o nome do alimento.', kcal: 'Escreva a energia por 100 g.' })
  })

  it('refuses text, negative values and values above the limits', () => {
    const result = validateForm({ ...filled, protein_g: 'muito', fat_g: '-1', carbs_g: '101', kcal: '1001', calcium_mg: '5001' })
    expect(result.errors).toEqual({
      protein_g: 'Escreva um número, por exemplo 12,5.',
      fat_g: 'Não pode ser negativo.',
      carbs_g: 'No máximo 100 por 100 g.',
      kcal: 'No máximo 1000 por 100 g.',
      calcium_mg: 'No máximo 5000 por 100 g.',
    })
  })

  it('refuses more sugars than carbs and more saturated fat than fat', () => {
    const result = validateForm({ ...filled, sugars_g: '11', fat_g: '2', saturated_fat_g: '2,5' })
    expect(result.errors).toEqual({
      sugars_g: 'Os açúcares fazem parte dos hidratos: não podem ser mais.',
      saturated_fat_g: 'A saturada faz parte da gordura: não pode ser mais.',
    })
    expect(validateForm({ ...filled, sugars_g: '10,5', fat_g: '2', saturated_fat_g: '2' }).errors).toBeNull()
  })

  it('round-trips a food through the form, unknown values included', () => {
    const f = food({ supermarkets: ['auchan'] })
    const form = formFromFood(f)
    expect(form.protein_g).toBe('0,3')
    expect(form.saturated_fat_g).toBe('')
    expect(form.supermarkets).toEqual(['auchan'])
    expect(validateForm(form).draft).toEqual(draftOf(f))
  })
})

describe('sourceAfterEdit', () => {
  const f = food()
  const draft = draftOf(f)

  it('keeps an INSA food as INSA when nothing changed (only supermarkets)', () => {
    expect(sourceAfterEdit(f, draft)).toBe('insa')
  })

  it('makes an INSA food "edited" when the name, section or a value changes', () => {
    expect(sourceAfterEdit(f, { ...draft, kcal: 53 })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, section: 'outros' })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, name: 'Maçã reineta' })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, saturated_fat_g: 0.1 })).toBe('edited')
    expect(sourceAfterEdit(f, { ...draft, calcium_mg: null })).toBe('edited')
  })

  it('keeps edited and manual foods as they are', () => {
    expect(sourceAfterEdit(food({ source: 'manual' }), { ...draft, kcal: 1 })).toBe('manual')
    expect(sourceAfterEdit(food({ source: 'edited' }), draft)).toBe('edited')
  })
})

describe('supermarketsLabel', () => {
  it('says Todos, a dash, or the names in a fixed order', () => {
    expect(supermarketsLabel([])).toBe('—')
    expect(supermarketsLabel(['intermarche', 'auchan', 'continente'])).toBe('Continente, Auchan, Intermarché')
    expect(supermarketsLabel([...SUPERMARKETS])).toBe('Todos')
    expect(supermarketsLabel(SUPERMARKETS.filter((s) => s !== 'auchan'))).not.toBe('Todos')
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
    const incoming = ['100', '101', '102', '103'].map((code) => ({ ...draftOf(food()), insa_code: code }))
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
