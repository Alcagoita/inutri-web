import {
  SECTIONS,
  dayPt,
  formToContent,
  mealsToForm,
  planMeals,
  sectionStamp,
  sectionToForm,
  validateSection,
  type AnamnesisSection,
  type UsualDayMeal,
} from './anamnesis'

// Made-up data only.
const TODAY = '2026-12-15'

const row = (over: Partial<AnamnesisSection> = {}): AnamnesisSection => ({
  section: 'allergies',
  content: {},
  updated_at: '2026-12-10T10:00:00Z',
  updated_by: 'professional',
  patient_filled_at: null,
  ...over,
})

const meal = (over: Partial<UsualDayMeal> = {}): UsualDayMeal => ({
  id: 'm1',
  position: 1,
  name: 'Pequeno-almoço',
  time: '08:00:00',
  place: 'Casa',
  foods: 'Pão com queijo',
  drinks: 'Café',
  filled_by: 'professional',
  updated_at: '2026-12-10T10:00:00Z',
  ...over,
})

describe('the sections', () => {
  it('has the ten sections of INU-100, with the keys the database accepts', () => {
    expect(SECTIONS.map((s) => s.key)).toEqual([
      'clinical_history', 'medication', 'allergies', 'weight_history', 'eating_habits',
      'usual_day', 'lifestyle', 'digestive', 'womens_health', 'motivation_goals',
    ])
    const keys = Object.fromEntries(SECTIONS.map((s) => [s.key, s.fields.map((f) => f.key)]))
    expect(keys.medication).toEqual(['medication', 'supplements', 'glp1_name', 'glp1_since', 'glp1_effects'])
    expect(keys.eating_habits).toEqual(['meal_times', 'appetite', 'preferences', 'aversions', 'snacking', 'eating_out', 'who_cooks', 'notes'])
    expect(keys.usual_day).toEqual(['snacks', 'weekend'])
  })

  it('shows the old record fields in their sections (INU-101 migration)', () => {
    const moved = [
      ['clinical_history', 'conditions', 'Antecedentes e diagnósticos'],
      ['clinical_history', 'lab_results', 'Análises recentes'],
      ['medication', 'medication', 'Medicação habitual'],
      ['allergies', 'allergies', 'Alergias'],
      ['weight_history', 'history', 'História do peso'],
      ['eating_habits', 'notes', 'Notas'],
      ['motivation_goals', 'goals', 'Objetivos'],
    ] as const
    for (const [section, key, label] of moved) {
      const form = sectionToForm(section, row({ section, content: { [key]: 'Texto antigo inventado' } }))
      expect(form[key]).toBe('Texto antigo inventado')
      expect(SECTIONS.find((s) => s.key === section)!.fields.find((f) => f.key === key)!.label).toBe(label)
    }
  })

  it('a section without a row is blank', () => {
    expect(sectionToForm('allergies', undefined)).toEqual({ allergies: '', intolerances: '' })
    expect(sectionStamp(undefined)).toEqual({ changed: null, patient: null })
  })

  it('saves only the fields with text, trimmed', () => {
    expect(formToContent('allergies', { allergies: '  Marisco ', intolerances: '   ' })).toEqual({ allergies: 'Marisco' })
    expect(formToContent('allergies', { allergies: '', intolerances: '' })).toEqual({})
  })

  it('checks only the GLP-1 start date: a real day, not in the future', () => {
    expect(validateSection('medication', { glp1_since: '' }, TODAY)).toBeNull()
    expect(validateSection('medication', { glp1_since: '2026-09-01' }, TODAY)).toBeNull()
    expect(validateSection('medication', { glp1_since: '2026-02-30' }, TODAY)).toBe('GLP-1: data inválida.')
    expect(validateSection('medication', { glp1_since: '2027-01-01' }, TODAY)).toBe('GLP-1: a data não pode ser no futuro.')
    expect(validateSection('allergies', { allergies: 'qualquer coisa' }, TODAY)).toBeNull()
  })
})

describe('the dates', () => {
  it('shows the day in Lisbon', () => {
    expect(dayPt('2026-12-10T10:00:00Z')).toBe('10/12/2026')
    expect(dayPt('2026-07-31T23:30:00Z')).toBe('01/08/2026')
  })

  it('shows the last change, and the patient while her answers are in it', () => {
    expect(sectionStamp(row())).toEqual({ changed: 'Alterado em 10/12/2026', patient: null })
    expect(sectionStamp(row({ updated_at: '2026-12-14T09:00:00Z', patient_filled_at: '2026-12-12T09:00:00Z' }))).toEqual({
      changed: 'Alterado em 14/12/2026',
      patient: 'Preenchido pela paciente em 12/12/2026',
    })
  })

  it('the usual day takes the latest date of the section and its meals', () => {
    const meals = [meal({ updated_at: '2026-12-13T09:00:00Z' }), meal({ id: 'm2', updated_at: '2026-12-11T09:00:00Z' })]
    expect(sectionStamp(row({ section: 'usual_day' }), meals).changed).toBe('Alterado em 13/12/2026')
    expect(sectionStamp(undefined, meals).changed).toBe('Alterado em 13/12/2026')
  })
})

describe('the usual food day', () => {
  it('lists the meals in the order of the day, time as HH:MM', () => {
    const lines = mealsToForm([meal({ id: 'm2', position: 2, name: 'Almoço', time: null, place: null }), meal()])
    expect(lines.map((l) => l.name)).toEqual(['Pequeno-almoço', 'Almoço'])
    expect(lines[0]).toMatchObject({ id: 'm1', time: '08:00', place: 'Casa', filled_by: 'professional' })
    expect(lines[1]).toMatchObject({ time: '', place: '' })
  })

  it('saves changed and new meals in order, and removes the ones taken out', () => {
    const saved = [meal(), meal({ id: 'm2', position: 2 })]
    const plan = planMeals(saved, [
      { id: 'm1', name: ' Pequeno-almoço ', time: '8:30', place: '', foods: 'Iogurte', drinks: '' },
      { name: 'Lanche', time: '', place: 'Trabalho', foods: 'Fruta', drinks: 'Água' },
    ])
    expect(plan).toEqual({
      save: [
        { id: 'm1', position: 1, name: 'Pequeno-almoço', time: '08:30', place: null, foods: 'Iogurte', drinks: null },
        { position: 2, name: 'Lanche', time: null, place: 'Trabalho', foods: 'Fruta', drinks: 'Água' },
      ],
      remove: ['m2'],
    })
  })

  it('drops a blank line and names an unnamed meal "Refeição"', () => {
    const plan = planMeals([], [
      { name: '', time: '', place: '', foods: '', drinks: '' },
      { name: '  ', time: '', place: '', foods: 'Sopa', drinks: '' },
    ])
    expect(plan).toEqual({ save: [{ position: 1, name: 'Refeição', time: null, place: null, foods: 'Sopa', drinks: null }], remove: [] })
  })

  it('refuses a time that is not HH:MM', () => {
    expect(planMeals([], [{ name: 'Jantar', time: '25:00', place: '', foods: '', drinks: '' }])).toEqual({
      errors: { 0: 'Hora no formato HH:MM (por exemplo 08:30).' },
    })
  })
})
