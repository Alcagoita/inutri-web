// Nutrition needs (INU-78): pure rules, so they can be tested without a server. Made-up data only in tests.
// Formulas and starting values decided in INU-76 (docs/decisoes.md in inutri). They are reference values for the
// professional: nothing here reaches the app or suggests a plan. Works for every app status, "Sem app" included.
import { age, type ClinicalRecord, type Sex } from '../clinical/model'
import type { ActivityLevel } from '../patients/model'

export const round1 = (n: number) => Math.round(n * 10) / 10

// ---------------------------------------------------------------------------
// Formulas
// ---------------------------------------------------------------------------

/** Body mass index: kg / m². */
export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100
  return weightKg / (m * m)
}

export type BmiClass = 'underweight' | 'normal' | 'overweight' | 'obesity1' | 'obesity2' | 'obesity3'

export const BMI_CLASS_LABEL: Record<BmiClass, string> = {
  underweight: 'Baixo peso',
  normal: 'Normal',
  overweight: 'Excesso de peso',
  obesity1: 'Obesidade I',
  obesity2: 'Obesidade II',
  obesity3: 'Obesidade III',
}

/** WHO classes, on the BMI as it is shown (one decimal), so the class always matches the number on screen. */
export function bmiClass(value: number): BmiClass {
  const v = round1(value)
  if (v < 18.5) return 'underweight'
  if (v < 25) return 'normal'
  if (v < 30) return 'overweight'
  if (v < 35) return 'obesity1'
  if (v < 40) return 'obesity2'
  return 'obesity3'
}

export type WaistRisk = 'normal' | 'increased' | 'high'

export const WAIST_RISK_LABEL: Record<WaistRisk, string> = {
  normal: 'Sem risco aumentado',
  increased: 'Risco aumentado',
  high: 'Risco muito aumentado',
}

/** WHO limits, in cm: increased from the first, very increased from the second. */
export const WAIST_LIMITS: Record<Sex, [number, number]> = { female: [80, 88], male: [94, 102] }

export function waistRisk(waistCm: number, sex: Sex): WaistRisk {
  const [increased, high] = WAIST_LIMITS[sex]
  if (waistCm >= high) return 'high'
  if (waistCm >= increased) return 'increased'
  return 'normal'
}

/** Basal metabolism, Mifflin-St Jeor, in kcal per day. */
export function basalMetabolism(weightKg: number, heightCm: number, ageYears: number, sex: Sex): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161)
}

export const ACTIVITY_FACTOR: Record<ActivityLevel, number> = { sedentary: 1.2, moderate: 1.55, intense: 1.725 }

/** Ideal weight: BMI 22 × height². */
export function idealWeight(heightCm: number): number {
  const m = heightCm / 100
  return 22 * m * m
}

/** The healthy weight range: BMI 18.5 to 24.9. */
export function healthyRange(heightCm: number): [number, number] {
  const m = heightCm / 100
  return [18.5 * m * m, 24.9 * m * m]
}

/** Adjusted weight: ideal + 0.25 × (current − ideal). */
export function adjustedWeight(weightKg: number, heightCm: number): number {
  const ideal = idealWeight(heightCm)
  return ideal + 0.25 * (weightKg - ideal)
}

/** The adjusted weight is used from BMI 30 (as shown, one decimal). */
export function usesAdjusted(bmiValue: number): boolean {
  return round1(bmiValue) >= 30
}

/** Water needs: 30 to 35 ml per kg, in ml per day. */
export function waterNeeds(referenceKg: number): [number, number] {
  return [30 * referenceKg, 35 * referenceKg]
}

// ---------------------------------------------------------------------------
// Objective and macronutrients
// ---------------------------------------------------------------------------

export type Objective = 'lose' | 'maintain' | 'gain'

export const OBJECTIVES: Record<Objective, { label: string; kcal: number; protein: number; carbs: number; fat: number }> = {
  lose: { label: 'Perda de peso', kcal: -500, protein: 25, carbs: 45, fat: 30 },
  maintain: { label: 'Manutenção', kcal: 0, protein: 20, carbs: 50, fat: 30 },
  gain: { label: 'Ganho de massa', kcal: 300, protein: 25, carbs: 50, fat: 25 },
}

export interface Targets {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

/**
 * The starting targets: the objective gives the kcal and the percentages. In the GLP-1 case the protein starts at
 * 1.2 g per kg of the reference weight (the adjusted weight from BMI 30), never below 25 %; carbohydrates and fat
 * share the rest 60 / 40. Percentages have one decimal and always add up to 100.
 */
export function startingTargets(energyKcal: number, objective: Objective, glp1: boolean, referenceKg: number): Targets {
  const o = OBJECTIVES[objective]
  const kcal = Math.round(energyKcal + o.kcal)
  if (!glp1) return { kcal, protein: o.protein, carbs: o.carbs, fat: o.fat }
  const protein = Math.min(100, Math.max(25, round1(((1.2 * referenceKg * 4) / kcal) * 100)))
  const carbs = round1((100 - protein) * 0.6)
  return { kcal, protein, carbs, fat: round1(100 - protein - carbs) }
}

/** Grams per day: protein and carbohydrates 4 kcal/g, fat 9 kcal/g. */
export function macroGrams(t: Targets): { protein: number; carbs: number; fat: number } {
  return {
    protein: Math.round((t.kcal * t.protein) / 100 / 4),
    carbs: Math.round((t.kcal * t.carbs) / 100 / 4),
    fat: Math.round((t.kcal * t.fat) / 100 / 9),
  }
}

// ---------------------------------------------------------------------------
// Everything worked out from the data used
// ---------------------------------------------------------------------------

export interface NeedsInputs {
  weight_kg: number
  height_cm: number
  age_years: number
  sex: Sex
  waist_cm: number | null
  activity_factor: number
}

export interface NeedsResults {
  bmi: number
  bmiClass: BmiClass
  waistRisk: WaistRisk | null
  basal: number
  energy: number
  ideal: number
  range: [number, number]
  adjusted: number
  usesAdjusted: boolean
  /** The weight the water and the GLP-1 protein count from. */
  reference: number
  water: [number, number]
}

export function needs(i: NeedsInputs): NeedsResults {
  const b = bmi(i.weight_kg, i.height_cm)
  const adjusted = adjustedWeight(i.weight_kg, i.height_cm)
  const useAdjusted = usesAdjusted(b)
  const reference = useAdjusted ? adjusted : i.weight_kg
  const basal = basalMetabolism(i.weight_kg, i.height_cm, i.age_years, i.sex)
  return {
    bmi: b,
    bmiClass: bmiClass(b),
    waistRisk: i.waist_cm === null ? null : waistRisk(i.waist_cm, i.sex),
    basal,
    energy: basal * i.activity_factor,
    ideal: idealWeight(i.height_cm),
    range: healthyRange(i.height_cm),
    adjusted,
    usesAdjusted: useAdjusted,
    reference,
    water: waterNeeds(reference),
  }
}

// ---------------------------------------------------------------------------
// What is missing, the form, and checking it
// ---------------------------------------------------------------------------

export type RecordPart = Pick<ClinicalRecord, 'birth_date' | 'height_cm' | 'sex'>

/** What the clinical record still needs before calculating, in the order shown. */
export function missingFromRecord(record: RecordPart | null): string[] {
  const missing: string[] = []
  if (!record?.height_cm) missing.push('a altura')
  if (!record?.sex) missing.push('o género')
  if (!record?.birth_date) missing.push('a data de nascimento')
  return missing
}

/**
 * The "Peso ideal e peso ajustado" window on the clinical record (INU-88), to help choose the target weight: the
 * same formulas as the "Cálculos" tab, from the record's height and sex and the initial weight. Not stored.
 */
export type WeightReference =
  | { missing: string[] }
  | { bmi: number; ideal: number; range: [number, number]; adjusted: number; usesAdjusted: boolean }

export function weightReference(i: { height_cm: number | null; sex: Sex | null; initial_weight_kg: number | null }): WeightReference {
  const missing: string[] = []
  if (!i.height_cm) missing.push('a altura')
  if (!i.sex) missing.push('o género')
  if (!i.initial_weight_kg) missing.push('o peso inicial')
  if (missing.length || !i.height_cm || !i.initial_weight_kg) return { missing }
  const b = bmi(i.initial_weight_kg, i.height_cm)
  return {
    bmi: b,
    ideal: idealWeight(i.height_cm),
    range: healthyRange(i.height_cm),
    adjusted: adjustedWeight(i.initial_weight_kg, i.height_cm),
    usesAdjusted: usesAdjusted(b),
  }
}

/** "a altura", "a altura e o género", "a altura, o género e a data de nascimento". */
export function listPt(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`
}

export interface NeedsForm {
  assessed_on: string
  weight_kg: string
  height_cm: string
  age_years: string
  sex: '' | Sex
  waist_cm: string
  activity_factor: string
  objective: Objective
  glp1: boolean
  target_kcal: string
  protein_pct: string
  carbs_pct: string
  fat_pct: string
}

export type NeedsErrors = Partial<Record<keyof NeedsForm | 'total', string>>

const typed = (n: number) => String(n).replace('.', ',')

/** A number typed with a comma or a point; null when it is not one. */
export function readNumber(text: string): number | null {
  const t = text.trim().replace(',', '.')
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null
}

export interface StartingData {
  record: RecordPart | null
  activity_level: ActivityLevel | null
  on_glp1: boolean
  /** The last confirmed measurements. */
  weight: { value: number; measured_on: string } | null
  waist: { value: number; measured_on: string } | null
}

/** The form filled from what the page already knows; every field stays editable. */
export function startingForm(d: StartingData, today: string): NeedsForm {
  const years = age(d.record?.birth_date ?? null, today)
  return {
    assessed_on: today,
    weight_kg: d.weight ? typed(round1(d.weight.value)) : '',
    height_cm: d.record?.height_cm ? typed(d.record.height_cm) : '',
    age_years: years !== null && years > 0 ? String(years) : '',
    sex: d.record?.sex ?? '',
    waist_cm: d.waist ? typed(round1(d.waist.value)) : '',
    activity_factor: d.activity_level ? typed(ACTIVITY_FACTOR[d.activity_level]) : '',
    objective: 'lose',
    glp1: d.on_glp1,
    target_kcal: '',
    protein_pct: '',
    carbs_pct: '',
    fat_pct: '',
  }
}

/** Checks the data used; returns the inputs, or what to fix. Limits match the database's. */
export function readInputs(f: NeedsForm): { inputs: NeedsInputs } | { errors: NeedsErrors } {
  const errors: NeedsErrors = {}
  const weight = readNumber(f.weight_kg)
  const height = readNumber(f.height_cm)
  const years = readNumber(f.age_years)
  const waist = f.waist_cm.trim() ? readNumber(f.waist_cm) : null
  const factor = readNumber(f.activity_factor)
  if (weight === null || weight < 20 || weight > 400) errors.weight_kg = 'Peso em kg, entre 20 e 400.'
  if (height === null || height < 50 || height > 250) errors.height_cm = 'Altura em cm, entre 50 e 250.'
  if (years === null || !Number.isInteger(years) || years < 1 || years > 120) errors.age_years = 'Idade em anos, entre 1 e 120.'
  if (!f.sex) errors.sex = 'Escolha o género.'
  if (f.waist_cm.trim() && (waist === null || waist < 30 || waist > 250)) errors.waist_cm = 'Perímetro da cintura em cm, entre 30 e 250.'
  if (factor === null || factor < 1 || factor > 2.5) errors.activity_factor = 'Fator entre 1 e 2,5 (por exemplo 1,55).'
  if (Object.keys(errors).length) return { errors }
  return {
    inputs: {
      weight_kg: round1(weight!),
      height_cm: round1(height!),
      age_years: years!,
      sex: f.sex as Sex,
      waist_cm: waist === null ? null : round1(waist),
      activity_factor: Math.round(factor! * 1000) / 1000,
    },
  }
}

export function targetsToForm(t: Targets): Pick<NeedsForm, 'target_kcal' | 'protein_pct' | 'carbs_pct' | 'fat_pct'> {
  return { target_kcal: String(t.kcal), protein_pct: typed(t.protein), carbs_pct: typed(t.carbs), fat_pct: typed(t.fat) }
}

const PCT = /^\d{1,3}([.,]\d)?$/

/** Checks the targets typed by hand: whole kcal, percentages with one decimal that add up to 100. */
export function readTargets(f: NeedsForm): { targets: Targets } | { errors: NeedsErrors } {
  const errors: NeedsErrors = {}
  const kcal = readNumber(f.target_kcal)
  if (kcal === null || !Number.isInteger(kcal) || kcal < 1 || kcal > 9999) errors.target_kcal = 'Kcal por dia, um número inteiro.'
  const pct = (key: 'protein_pct' | 'carbs_pct' | 'fat_pct') => {
    const v = PCT.test(f[key].trim()) ? readNumber(f[key]) : null
    if (v === null || v > 100) errors[key] = 'Entre 0 e 100, com uma casa decimal.'
    return v ?? 0
  }
  const protein = pct('protein_pct')
  const carbs = pct('carbs_pct')
  const fat = pct('fat_pct')
  const total = round1(protein + carbs + fat)
  if (!errors.protein_pct && !errors.carbs_pct && !errors.fat_pct && total !== 100)
    errors.total = `As percentagens têm de somar 100 % (agora somam ${typed(total)} %).`
  if (Object.keys(errors).length) return { errors }
  return { targets: { kcal: kcal!, protein, carbs, fat } }
}

// ---------------------------------------------------------------------------
// A saved calculation (table nutrition_assessments): the data used and the targets chosen. It never changes.
// ---------------------------------------------------------------------------

export interface Assessment extends NeedsInputs {
  id: string
  assessed_on: string
  objective: Objective
  glp1: boolean
  target_kcal: number
  protein_pct: number
  carbs_pct: number
  fat_pct: number
  created_at: string
}

export type NewAssessment = Omit<Assessment, 'id' | 'created_at'>

/** Checks the whole form for saving. */
export function validateAssessment(f: NeedsForm, today: string): { assessment: NewAssessment } | { errors: NeedsErrors } {
  const inputs = readInputs(f)
  const targets = readTargets(f)
  const errors: NeedsErrors = {
    ...('errors' in inputs ? inputs.errors : {}),
    ...('errors' in targets ? targets.errors : {}),
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.assessed_on)) errors.assessed_on = 'Escreva a data.'
  else if (f.assessed_on > today) errors.assessed_on = 'A data não pode ser depois de hoje.'
  if (Object.keys(errors).length || 'errors' in inputs || 'errors' in targets) return { errors }
  const t = targets.targets
  return {
    assessment: {
      ...inputs.inputs,
      assessed_on: f.assessed_on,
      objective: f.objective,
      glp1: f.glp1,
      target_kcal: t.kcal,
      protein_pct: t.protein,
      carbs_pct: t.carbs,
      fat_pct: t.fat,
    },
  }
}

/** Newest first; on the same day, the last saved first. */
export function sortAssessments(list: Assessment[]): Assessment[] {
  return [...list].sort((a, b) => b.assessed_on.localeCompare(a.assessed_on) || b.created_at.localeCompare(a.created_at))
}

// ---------------------------------------------------------------------------
// Numbers the Portuguese way
// ---------------------------------------------------------------------------

const ONE = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const WHOLE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 })
const UP_TO_THREE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 3 })

export const oneDecimal = (n: number) => ONE.format(n)
export const whole = (n: number) => WHOLE.format(Math.round(n))
export const factorLabel = (n: number) => UP_TO_THREE.format(n)
/** "2,0–2,3 L" from ml. */
export const litres = ([min, max]: [number, number]) => `${ONE.format(min / 1000)}–${ONE.format(max / 1000)} L`

// ---------------------------------------------------------------------------
// The plan against the last calculation (INU-85): only on the website, for the professional
// ---------------------------------------------------------------------------

export type Gap = 'below' | 'on' | 'above'

export interface Comparison {
  /** The plan's value and the target, whole numbers as shown. */
  value: number
  target: number
  /** Plan minus target. */
  difference: number
  gap: Gap
  /** "faltam 50", "mais 50" or "na meta". */
  text: string
}

/** One value of the plan against its target, on whole numbers, as they are shown. */
export function compareWithTarget(value: number, target: number): Comparison {
  const v = Math.round(value)
  const t = Math.round(target)
  const difference = v - t
  const gap: Gap = difference < 0 ? 'below' : difference > 0 ? 'above' : 'on'
  const text = gap === 'below' ? `faltam ${whole(-difference)}` : gap === 'above' ? `mais ${whole(difference)}` : 'na meta'
  return { value: v, target: t, difference, gap, text }
}

export interface PlanComparison {
  kcal: Comparison
  protein: Comparison
  carbs: Comparison
  fat: Comparison
}

/** The plan's day totals against the targets of a calculation: energy in kcal, macronutrients in grams. */
export function compareWithAssessment(
  day: { kcal: number; protein_g: number; carbs_g: number; fat_g: number },
  a: Pick<Assessment, 'target_kcal' | 'protein_pct' | 'carbs_pct' | 'fat_pct'>,
): PlanComparison {
  const g = macroGrams({ kcal: a.target_kcal, protein: a.protein_pct, carbs: a.carbs_pct, fat: a.fat_pct })
  return {
    kcal: compareWithTarget(day.kcal, a.target_kcal),
    protein: compareWithTarget(day.protein_g, g.protein),
    carbs: compareWithTarget(day.carbs_g, g.carbs),
    fat: compareWithTarget(day.fat_g, g.fat),
  }
}
