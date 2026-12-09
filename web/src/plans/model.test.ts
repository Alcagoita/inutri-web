import {
  currentPlan,
  dayTotals,
  draftToSave,
  feedbackDayLabel,
  formatValue,
  hasErrors,
  mealTotals,
  newPlanDates,
  planStateLabel,
  planToEnd,
  publishedHistory,
  readGrams,
  usesInsa,
  validateSheet,
  versionLabel,
  workingVersion,
  type Plan,
  type PlanFood,
  type PlanVersion,
  type Sheet,
  type SheetMeal,
  dayMicronutrients,
  editPatientText,
  followsCalculations,
  mealText,
  mealValuesLabel,
  patientText,
  refreshFromCalculations,
  timeLabel,
  validTime,
} from './model'

// Made-up foods and plans only.
const TODAY = '2026-12-03'
const oats: PlanFood = { id: 'f1', name: 'Flocos de aveia', source: 'insa', kcal: 380, protein_g: 13, carbs_g: 60, fat_g: 7, fibre_g: 10, sugars_g: 1, saturated_fat_g: 1.2, calcium_mg: 50 }
const yoghurt: PlanFood = { id: 'f2', name: 'Iogurte natural', source: 'manual', kcal: 60, protein_g: 10, carbs_g: 4, fat_g: 0, fibre_g: 0, sugars_g: 4, saturated_fat_g: null, calcium_mg: 120 }

const breakfast = (): SheetMeal => ({
  key: 'm1',
  name: 'Pequeno-almoço',
  items: [
    { key: 'i1', food: oats, grams: '40' },
    { key: 'i2', food: yoghurt, grams: '125' },
  ],
})

const plan = (id: string, start_date: string, end_date: string): Plan => ({ id, start_date, end_date, medication_weekday: null })
const version = (id: string, n: number, status: PlanVersion['status'], published_at: string | null = null): PlanVersion => ({
  id,
  plan_id: 'p1',
  version: n,
  status,
  note_to_patient: null,
  published_at,
})

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  start_date: '2026-12-04',
  end_date: '2026-12-31',
  medication_weekday: null,
  note: '',
  meals: [breakfast()],
  ...over,
})

describe('readGrams', () => {
  it('reads a positive number, comma or dot, to one decimal', () => {
    expect(readGrams('40')).toBe(40)
    expect(readGrams(' 12,5 ')).toBe(12.5)
    expect(readGrams('12.34')).toBe(12.3)
  })
  it('refuses empty, zero, negative and text', () => {
    for (const t of ['', '0', '-3', 'abc', '1000000']) expect(readGrams(t)).toBeNull()
  })
})

describe('totals', () => {
  it('a meal adds its foods: value per 100 g × grams / 100', () => {
    expect(mealTotals(breakfast())).toEqual({ kcal: 227, protein_g: 17.7, carbs_g: 29, fat_g: 2.8, fibre_g: 4 })
  })

  it('the day adds the meals and gives the share of energy at 4/4/9 kcal per gram', () => {
    const lunch: SheetMeal = { key: 'm2', name: 'Almoço', items: [{ key: 'i3', food: yoghurt, grams: '100' }] }
    const day = dayTotals([breakfast(), lunch])
    expect(day.kcal).toBe(287)
    expect(day.protein_g).toBe(27.7)
    // 27.7 × 4 / 287 = 38.6 %, 33 × 4 / 287 = 46.0 %, 2.8 × 9 / 287 = 8.8 %
    expect([day.protein_pct, day.carbs_pct, day.fat_pct]).toEqual([39, 46, 9])
  })

  it('a line without valid grams counts 0, and a day without energy has no shares', () => {
    const meal: SheetMeal = { key: 'm', name: 'Lanche', items: [{ key: 'i', food: oats, grams: '' }] }
    expect(mealTotals(meal).kcal).toBe(0)
    expect(dayTotals([meal]).protein_pct).toBeNull()
  })

  it('the INSA source line shows only with an INSA food, as imported or edited', () => {
    expect(usesInsa([breakfast()])).toBe(true)
    expect(usesInsa([{ key: 'm', name: 'x', items: [{ key: 'i', food: yoghurt, grams: '1' }] }])).toBe(false)
    expect(usesInsa([{ key: 'm', name: 'x', items: [{ key: 'i', food: { ...yoghurt, source: 'edited' }, grams: '1' }] }])).toBe(true)
  })

  it('kcal show without decimals, grams with one, in Portuguese', () => {
    expect(formatValue('kcal', 227.4)).toBe('227')
    expect(formatValue('protein_g', 17.7)).toBe('17,7')
    expect(formatValue('fat_g', 0)).toBe('0,0')
  })
})

describe('validateSheet', () => {
  it('a complete sheet has no errors', () => {
    expect(hasErrors(validateSheet(sheet(), false, []))).toBe(false)
  })

  it('needs both dates, the end not before the start', () => {
    expect(validateSheet(sheet({ start_date: '' }), false, []).start_date).toBe('Escreva a data de início.')
    expect(validateSheet(sheet({ end_date: '2026-12-01' }), false, []).end_date).toBe('O fim não pode ser antes do início.')
  })

  it('refuses dates that overlap another plan', () => {
    const errors = validateSheet(sheet(), false, [plan('p0', '2026-11-20', '2026-12-10')])
    expect(errors.start_date).toBe('Coincide com o plano de 20 nov a 10 dez 2026.')
  })

  it('the medication day is for GLP-1 patients only', () => {
    expect(validateSheet(sheet({ medication_weekday: 1 }), false, []).medication_weekday).toBeDefined()
    expect(validateSheet(sheet({ medication_weekday: 1 }), true, []).medication_weekday).toBeUndefined()
  })

  it('every meal has a name and every food a quantity, keyed by line', () => {
    const meal = { ...breakfast(), name: ' ' }
    meal.items[1] = { ...meal.items[1], grams: '0' }
    const errors = validateSheet(sheet({ meals: [meal] }), false, [])
    expect(errors.meals).toBe('Dê um nome a cada refeição.')
    expect(Object.keys(errors.grams ?? {})).toEqual(['i2'])
  })
})

describe('plans and versions', () => {
  const plans = [plan('old', '2026-10-01', '2026-10-28'), plan('now', '2026-11-20', '2026-12-17')]

  it('opens the plan running today, else the next, else the last', () => {
    expect(currentPlan(plans, TODAY)?.id).toBe('now')
    expect(currentPlan([plan('next', '2027-01-05', '2027-02-01'), plans[0]], TODAY)?.id).toBe('next')
    expect(currentPlan([plans[0]], TODAY)?.id).toBe('old')
    expect(currentPlan([], TODAY)).toBeNull()
  })

  it('a new plan starts the day after the last one ends, as long as it; 4 weeks from today without one', () => {
    expect(newPlanDates([], TODAY)).toEqual({ start_date: TODAY, end_date: '2026-12-30' })
    expect(newPlanDates(plans, TODAY)).toEqual({ start_date: '2026-12-18', end_date: '2027-01-14' })
    expect(newPlanDates([plans[0]], TODAY)).toEqual({ start_date: TODAY, end_date: '2026-12-30' })
  })

  it('a plan starting while another runs ends that one the day before', () => {
    expect(planToEnd(plans, '2026-12-10')).toEqual({ plan: plans[1], end_date: '2026-12-09' })
    expect(planToEnd(plans, '2026-12-18')).toBeNull()
    expect(planToEnd(plans, '2026-11-20')).toBeNull()
  })

  it('saving edits the draft in place, or makes a new version after a published one', () => {
    expect(draftToSave([])).toEqual({ version: 1 })
    expect(draftToSave([version('v1', 1, 'published', '2026-11-16T10:00:00Z')])).toEqual({ version: 2 })
    expect(draftToSave([version('v1', 1, 'published'), version('v2', 2, 'draft')])).toEqual({ id: 'v2' })
  })

  it('history lists published versions, newest first; the sheet works on the newest', () => {
    const all = [version('v1', 1, 'published'), version('v3', 3, 'draft'), version('v2', 2, 'published')]
    expect(publishedHistory(all).map((v) => v.id)).toEqual(['v2', 'v1'])
    expect(workingVersion(all)?.id).toBe('v3')
  })

  it('labels the version the professional is looking at', () => {
    const v1 = version('v1', 1, 'published', '2026-11-16T10:00:00Z')
    expect(versionLabel([])).toBe('Ainda sem versão guardada')
    expect(versionLabel([v1])).toBe('Versão 1 · publicada a 16 nov 2026')
    expect(versionLabel([v1, version('v2', 2, 'draft')])).toBe('Versão 2 · rascunho por publicar (a app mostra a versão 1)')
  })

  it('a plan past its end date no longer shows in the app', () => {
    expect(planStateLabel(plans[0], TODAY)).toBe('Terminou a 28 out 2026 · já não aparece na app')
    expect(planStateLabel(plans[1], TODAY)).toBe('A decorrer')
    expect(planStateLabel(plan('n', '2027-01-05', '2027-02-01'), TODAY)).toBe('Começa a 5 jan 2027')
  })
})

describe('feedbackDayLabel', () => {
  it('the first feedback day is 8 days after the first consult, then every 7 days (INU-54)', () => {
    expect(feedbackDayLabel('2026-11-30', TODAY)).toBe(
      'O feedback semanal abre a 8 dez 2026, e depois de 7 em 7 dias (terça-feira).',
    )
    expect(feedbackDayLabel('2026-11-01', TODAY)).toBe(
      'O feedback semanal abre de 7 em 7 dias a contar da primeira consulta (segunda-feira).',
    )
  })
})

describe('micronutrients of the day (INU-85)', () => {
  it('adds the known values and counts the foods without one, never as 0', () => {
    // 40 g oats (fibre 10, sugars 1, saturated 1,2, calcium 50 per 100 g) + 125 g yoghurt (sugars 4, saturated unknown, calcium 120).
    expect(dayMicronutrients([breakfast()])).toEqual({
      fibre_g: { value: 4, unknown: 0 },
      sugars_g: { value: 5.4, unknown: 0 },
      saturated_fat_g: { value: 0.5, unknown: 1 },
      calcium_mg: { value: 170, unknown: 0 },
    })
  })

  it('a line without valid grams counts 0; no meals, all 0', () => {
    const meal: SheetMeal = { key: 'm', name: 'Lanche', items: [{ key: 'i', food: oats, grams: '' }] }
    expect(dayMicronutrients([meal]).calcium_mg).toEqual({ value: 0, unknown: 0 })
    expect(dayMicronutrients([]).fibre_g).toEqual({ value: 0, unknown: 0 })
  })
})

describe('patient plan (INU-82)', () => {
  const chicken: PlanFood = { ...yoghurt, id: 'f3', name: 'Peito de frango, sem pele', kcal: 110, protein_g: 23, carbs_g: 0, fat_g: 1.5 }
  const oil: PlanFood = { ...yoghurt, id: 'f4', name: 'Azeite virgem extra', kcal: 900, protein_g: 0, carbs_g: 0, fat_g: 100 }
  const uht: PlanFood = { ...yoghurt, id: 'f5', name: 'UHT leite meio-gordo', kcal: 46, protein_g: 3.3, carbs_g: 4.8, fat_g: 1.6 }
  const lunch = (): SheetMeal => ({
    key: 'm2',
    name: 'Almoço',
    items: [
      { key: 'a', food: chicken, grams: '100' },
      { key: 'b', food: oil, grams: '12,5' },
    ],
  })

  it('writes one food per line, quantity first, in the order of the calculations', () => {
    expect(mealText(lunch())).toBe('100 g de peito de frango, sem pele\n12,5 g de azeite virgem extra')
  })

  it('keeps a name that starts with capitals, leaves out lines without valid grams, and has no thousands separator', () => {
    const meal: SheetMeal = {
      key: 'm',
      name: 'Lanche',
      items: [
        { key: 'a', food: uht, grams: '1250' },
        { key: 'b', food: oats, grams: '' },
        { key: 'c', food: yoghurt, grams: '0' },
      ],
    }
    expect(mealText(meal)).toBe('1250 g de UHT leite meio-gordo')
    expect(mealText({ items: [] })).toBe('')
  })

  it('follows the calculations until she edits the text', () => {
    const meal = lunch()
    expect(followsCalculations(meal)).toBe(true)
    expect(followsCalculations({ ...meal, patient_text: null })).toBe(true)
    expect(patientText(meal)).toBe(mealText(meal))
    // Changing the grams changes the text while it still follows.
    const more = { ...meal, items: [{ ...meal.items[0], grams: '150' }, meal.items[1]] }
    expect(patientText(more)).toMatch(/^150 g de peito de frango/)
  })

  it('keeps the edited text when the calculations change, even an empty one', () => {
    const edited = editPatientText(lunch(), 'Peixe grelhado com legumes')
    expect(followsCalculations(edited)).toBe(false)
    const changed = { ...edited, items: [{ ...edited.items[0], grams: '200' }] }
    expect(patientText(changed)).toBe('Peixe grelhado com legumes')
    expect(patientText(editPatientText(lunch(), ''))).toBe('')
  })

  it('"Atualizar a partir dos cálculos" makes the text follow the calculations again', () => {
    const edited = { ...editPatientText(lunch(), 'Peixe grelhado'), items: [{ key: 'a', food: chicken, grams: '120' }] }
    const back = refreshFromCalculations(edited)
    expect(followsCalculations(back)).toBe(true)
    expect(back.patient_text).toBeNull()
    expect(patientText(back)).toBe('120 g de peito de frango, sem pele')
    // Nothing else of the meal changes.
    expect({ ...back, patient_text: undefined }).toEqual({ ...edited, patient_text: undefined })
  })

  it('checks and shows the time', () => {
    expect(validTime('')).toBe(true)
    expect(validTime(undefined)).toBe(true)
    expect(validTime('08:00')).toBe(true)
    expect(validTime('23:59')).toBe(true)
    expect(validTime('24:00')).toBe(false)
    expect(validTime('8h')).toBe(false)
    expect(timeLabel('08:00')).toBe('8h')
    expect(timeLabel('10:30')).toBe('10h30')
    expect(timeLabel('')).toBe('')
    const sheet: Sheet = { start_date: '2026-12-01', end_date: '2026-12-28', medication_weekday: null, note: '', meals: [{ ...lunch(), time: '25:00' }] }
    expect(validateSheet(sheet, false, []).times).toBe('Escreva a hora como 08:00.')
  })

  it('shows the meal totals to the patient, never per food', () => {
    expect(mealValuesLabel(lunch())).toBe('223 kcal · proteína 23,0 g · hidratos 0,0 g · gordura 14,0 g')
  })
})
