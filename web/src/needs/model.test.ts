import {
  adjustedWeight,
  basalMetabolism,
  bmi,
  bmiClass,
  healthyRange,
  idealWeight,
  listPt,
  litres,
  macroGrams,
  missingFromRecord,
  needs,
  readInputs,
  readNumber,
  readTargets,
  round1,
  weightReference,
  sortAssessments,
  compareWithAssessment,
  compareWithTarget,
  startingForm,
  startingTargets,
  targetsToForm,
  usesAdjusted,
  validateAssessment,
  waistRisk,
  waterNeeds,
  type Assessment,
  type NeedsForm,
} from './model'

// Made-up people only.
const TODAY = '2026-12-05'

// A woman: 92,4 kg, 166 cm, 42 years, waist 96 cm, moderate activity.
const ana = { weight_kg: 92.4, height_cm: 166, age_years: 42, sex: 'female' as const, waist_cm: 96, activity_factor: 1.55 }

describe('formulas (INU-76)', () => {
  it('BMI is kg / m²', () => {
    expect(bmi(92.4, 166)).toBeCloseTo(33.53, 2)
    expect(bmi(80, 180)).toBeCloseTo(24.69, 2)
  })

  it('classifies the BMI the WHO way, on the number as shown', () => {
    expect(bmiClass(18.4)).toBe('underweight')
    expect(bmiClass(18.46)).toBe('normal') // shown as 18,5
    expect(bmiClass(24.9)).toBe('normal')
    expect(bmiClass(24.96)).toBe('overweight') // shown as 25,0
    expect(bmiClass(29.9)).toBe('overweight')
    expect(bmiClass(30)).toBe('obesity1')
    expect(bmiClass(34.9)).toBe('obesity1')
    expect(bmiClass(35)).toBe('obesity2')
    expect(bmiClass(39.9)).toBe('obesity2')
    expect(bmiClass(40)).toBe('obesity3')
  })

  it('waist risk by sex: women from 80 and 88 cm, men from 94 and 102 cm', () => {
    expect(waistRisk(79.9, 'female')).toBe('normal')
    expect(waistRisk(80, 'female')).toBe('increased')
    expect(waistRisk(88, 'female')).toBe('high')
    expect(waistRisk(93.9, 'male')).toBe('normal')
    expect(waistRisk(94, 'male')).toBe('increased')
    expect(waistRisk(101.9, 'male')).toBe('increased')
    expect(waistRisk(102, 'male')).toBe('high')
  })

  it('basal metabolism is Mifflin-St Jeor', () => {
    expect(basalMetabolism(92.4, 166, 42, 'female')).toBeCloseTo(1590.5, 5)
    expect(basalMetabolism(80, 180, 30, 'male')).toBeCloseTo(1780, 5)
  })

  it('ideal weight at BMI 22, the healthy range at 18,5–24,9, the adjusted weight at 25 %', () => {
    expect(idealWeight(166)).toBeCloseTo(60.62, 2)
    const [low, high] = healthyRange(166)
    expect(low).toBeCloseTo(50.98, 2)
    expect(high).toBeCloseTo(68.61, 2)
    expect(adjustedWeight(92.4, 166)).toBeCloseTo(68.57, 2)
  })

  it('the adjusted weight is used from BMI 30, as shown', () => {
    expect(usesAdjusted(29.9)).toBe(false)
    expect(usesAdjusted(29.96)).toBe(true)
    expect(usesAdjusted(33.5)).toBe(true)
  })

  it('water: 30 to 35 ml per kg', () => {
    expect(waterNeeds(70)).toEqual([2100, 2450])
    expect(litres([2100, 2450])).toBe('2,1–2,5 L')
  })

  it('puts it all together, with the adjusted weight for water from BMI 30', () => {
    const r = needs(ana)
    expect(r.bmiClass).toBe('obesity1')
    expect(r.waistRisk).toBe('high')
    expect(r.energy).toBeCloseTo(1590.5 * 1.55, 5)
    expect(r.usesAdjusted).toBe(true)
    expect(r.reference).toBeCloseTo(68.57, 2)
    expect(litres(r.water)).toBe('2,1–2,4 L')
    // Below BMI 30 the current weight counts, and no waist means no risk shown.
    const lean = needs({ ...ana, weight_kg: 60, waist_cm: null })
    expect(lean.usesAdjusted).toBe(false)
    expect(lean.reference).toBe(60)
    expect(lean.waistRisk).toBeNull()
  })
})

describe('objective and macronutrients', () => {
  it('the objective gives the kcal and the starting percentages', () => {
    expect(startingTargets(2465.3, 'lose', false, 68.6)).toEqual({ kcal: 1965, protein: 25, carbs: 45, fat: 30 })
    expect(startingTargets(2465.3, 'maintain', false, 68.6)).toEqual({ kcal: 2465, protein: 20, carbs: 50, fat: 30 })
    expect(startingTargets(2465.3, 'gain', false, 68.6)).toEqual({ kcal: 2765, protein: 25, carbs: 50, fat: 25 })
  })

  it('GLP-1: protein from 1,2 g per kg, carbohydrates and fat 60 / 40 of the rest, adding up to 100', () => {
    // 1,2 × 80 kg × 4 kcal = 384 kcal of 1000 kcal = 38,4 %.
    const t = startingTargets(1500, 'lose', true, 80)
    expect(t).toEqual({ kcal: 1000, protein: 38.4, carbs: 37, fat: 24.6 })
    expect(t.protein + t.carbs + t.fat).toBeCloseTo(100, 10)
  })

  it('GLP-1: the protein never starts below 25 %', () => {
    expect(startingTargets(2465.3, 'maintain', true, 68.6)).toEqual({ kcal: 2465, protein: 25, carbs: 45, fat: 30 })
  })

  it('grams: 4 kcal per gram of protein and carbohydrates, 9 of fat', () => {
    expect(macroGrams({ kcal: 2000, protein: 25, carbs: 45, fat: 30 })).toEqual({ protein: 125, carbs: 225, fat: 67 })
  })
})

describe('what is missing', () => {
  it('names what the clinical record still needs, in Portuguese', () => {
    expect(missingFromRecord(null)).toEqual(['a altura', 'o género', 'a data de nascimento'])
    expect(missingFromRecord({ height_cm: 166, sex: null, birth_date: '1984-03-12' })).toEqual(['o género'])
    expect(missingFromRecord({ height_cm: 166, sex: 'female', birth_date: '1984-03-12' })).toEqual([])
    expect(listPt(['a altura'])).toBe('a altura')
    expect(listPt(['a altura', 'o género'])).toBe('a altura e o género')
    expect(listPt(['a altura', 'o género', 'a data de nascimento'])).toBe('a altura, o género e a data de nascimento')
  })
})

describe('the form', () => {
  const start = () =>
    startingForm(
      {
        record: { height_cm: 166, sex: 'female', birth_date: '1984-03-12' },
        activity_level: 'moderate',
        on_glp1: true,
        weight: { value: 92.44, measured_on: '2026-11-16' },
        waist: { value: 96, measured_on: '2026-11-16' },
      },
      TODAY,
    )

  it('starts from the record, the last measurements and the activity level', () => {
    expect(start()).toMatchObject({
      assessed_on: TODAY,
      weight_kg: '92,4',
      height_cm: '166',
      age_years: '42',
      sex: 'female',
      waist_cm: '96',
      activity_factor: '1,55',
      objective: 'lose',
      glp1: true,
    })
  })

  it('without a measurement or an activity level, those fields start empty', () => {
    const f = startingForm({ record: { height_cm: 170, sex: 'male', birth_date: '1990-01-01' }, activity_level: null, on_glp1: false, weight: null, waist: null }, TODAY)
    expect(f).toMatchObject({ weight_kg: '', waist_cm: '', activity_factor: '', glp1: false })
  })

  it('reads numbers with a comma or a point', () => {
    expect(readNumber('92,4')).toBe(92.4)
    expect(readNumber(' 1.725 ')).toBe(1.725)
    expect(readNumber('abc')).toBeNull()
    expect(readNumber('')).toBeNull()
  })

  it('checks the data used', () => {
    expect(readInputs(start())).toEqual({ inputs: ana })
    const bad: NeedsForm = { ...start(), weight_kg: '0', height_cm: '1,66', age_years: '42,5', sex: '', waist_cm: '5', activity_factor: '3' }
    expect(readInputs(bad)).toEqual({
      errors: {
        weight_kg: 'Peso em kg, entre 20 e 400.',
        height_cm: 'Altura em cm, entre 50 e 250.',
        age_years: 'Idade em anos, entre 1 e 120.',
        sex: 'Escolha o género.',
        waist_cm: 'Perímetro da cintura em cm, entre 30 e 250.',
        activity_factor: 'Fator entre 1 e 2,5 (por exemplo 1,55).',
      },
    })
    // The waist is optional.
    expect(readInputs({ ...start(), waist_cm: '' })).toEqual({ inputs: { ...ana, waist_cm: null } })
  })

  it('the targets typed by hand add up to 100', () => {
    const f = { ...start(), ...targetsToForm({ kcal: 1800, protein: 25, carbs: 45, fat: 30 }) }
    expect(readTargets(f)).toEqual({ targets: { kcal: 1800, protein: 25, carbs: 45, fat: 30 } })
    expect(readTargets({ ...f, fat_pct: '29,9' })).toEqual({ errors: { total: 'As percentagens têm de somar 100 % (agora somam 99,9 %).' } })
    expect(readTargets({ ...f, target_kcal: '1800,5', protein_pct: '25,55' })).toEqual({
      errors: { target_kcal: 'Kcal por dia, um número inteiro.', protein_pct: 'Entre 0 e 100, com uma casa decimal.' },
    })
  })

  it('saves the data used and the targets chosen, with the date', () => {
    const f = { ...start(), ...targetsToForm({ kcal: 1800, protein: 30, carbs: 40, fat: 30 }) }
    expect(validateAssessment(f, TODAY)).toEqual({
      assessment: { ...ana, assessed_on: TODAY, objective: 'lose', glp1: true, target_kcal: 1800, protein_pct: 30, carbs_pct: 40, fat_pct: 30 },
    })
    expect(validateAssessment({ ...f, assessed_on: '2026-12-06' }, TODAY)).toEqual({ errors: { assessed_on: 'A data não pode ser depois de hoje.' } })
  })
})

describe('history', () => {
  it('newest first; on the same day, the last saved first', () => {
    const a = (id: string, assessed_on: string, created_at: string) => ({ id, assessed_on, created_at }) as Assessment
    expect(
      sortAssessments([a('1', '2026-10-01', '2026-10-01T10:00:00Z'), a('2', '2026-11-16', '2026-11-16T09:00:00Z'), a('3', '2026-11-16', '2026-11-16T11:00:00Z')]).map(
        (x) => x.id,
      ),
    ).toEqual(['3', '2', '1'])
  })
})

// The plan against the last calculation (INU-85). Made-up numbers only.
describe('the plan against its targets', () => {
  it('says how far the plan is from the target, on whole numbers as shown', () => {
    expect(compareWithTarget(1650, 1700)).toEqual({ value: 1650, target: 1700, difference: -50, gap: 'below', text: 'faltam 50' })
    expect(compareWithTarget(1712.4, 1700)).toMatchObject({ difference: 12, gap: 'above', text: 'mais 12' })
    // 1699.6 is shown as 1700: on target, never "faltam 0".
    expect(compareWithTarget(1699.6, 1700)).toMatchObject({ difference: 0, gap: 'on', text: 'na meta' })
    expect(compareWithTarget(0, 1700).text).toBe('faltam 1700')
    expect(compareWithTarget(12500, 10000)).toMatchObject({ target: 10000, difference: 2500 })
    expect(compareWithTarget(12500, 10000).text).toBe('mais 2500')
  })

  it('compares energy in kcal and the macronutrients in grams of the targets', () => {
    const versus = compareWithAssessment(
      { kcal: 1650, protein_g: 110.3, carbs_g: 180, fat_g: 57 },
      { target_kcal: 1700, protein_pct: 25, carbs_pct: 45, fat_pct: 30 },
    )
    // 1700 kcal: protein 25 % → 106 g, carbs 45 % → 191 g, fat 30 % → 57 g.
    expect(versus.kcal.text).toBe('faltam 50')
    expect(versus.protein.text).toBe('mais 4')
    expect(versus.carbs.text).toBe('faltam 11')
    expect(versus.fat.text).toBe('na meta')
  })
})

describe('the ideal and adjusted weight window on the clinical record (INU-88)', () => {
  it('says what is missing, in order', () => {
    expect(weightReference({ height_cm: null, sex: null, initial_weight_kg: null })).toEqual({ missing: ['a altura', 'o género', 'o peso inicial'] })
    expect(weightReference({ height_cm: 166, sex: 'female', initial_weight_kg: null })).toEqual({ missing: ['o peso inicial'] })
  })

  it('uses the same formulas as the Cálculos tab', () => {
    const r = weightReference({ height_cm: 166, sex: 'female', initial_weight_kg: 90 })
    expect(r).toEqual({
      bmi: bmi(90, 166),
      ideal: idealWeight(166),
      range: healthyRange(166),
      adjusted: adjustedWeight(90, 166),
      usesAdjusted: true,
    })
    expect('ideal' in r && round1(r.ideal)).toBe(60.6)
    expect('adjusted' in r && round1(r.adjusted)).toBe(68)
  })

  it('the adjusted weight is not used below BMI 30', () => {
    const r = weightReference({ height_cm: 166, sex: 'female', initial_weight_kg: 70 })
    expect('usesAdjusted' in r && r.usesAdjusted).toBe(false)
  })
})
