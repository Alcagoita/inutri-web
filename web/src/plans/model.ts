// The plan sheet (INU-10): pure rules, so they can be tested without a server. Made-up data only in tests.
// Each plan is built by hand by the professional: nothing here suggests, generates or copies a plan.
import type { Source } from '../foods/model'
import { daysBetween, shortDate } from '../patients/model'

/** A food as the sheet needs it: values per 100 g. */
export interface PlanFood {
  id: string
  name: string
  source: Source
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fibre_g: number
  /** May be unknown (null), which is not 0 (INU-41). */
  sugars_g: number | null
  saturated_fat_g: number | null
  calcium_mg: number | null
}

export interface Plan {
  id: string
  start_date: string
  end_date: string
  /** 0 = Sunday … 6 = Saturday (as PostgreSQL and JavaScript count). GLP-1 patients only. */
  medication_weekday: number | null
}

export interface PlanVersion {
  id: string
  plan_id: string
  version: number
  status: 'draft' | 'published'
  note_to_patient: string | null
  published_at: string | null
}

/** One food line on the sheet. Grams stay as typed until saved. */
export interface SheetItem {
  key: string
  food: PlanFood
  grams: string
}

export interface SheetMeal {
  key: string
  name: string
  items: SheetItem[]
  /** Patient plan (INU-82): time of day as "HH:MM", or empty. */
  time?: string
  /** Patient plan (INU-82): the text she edited; null or missing while the meal follows the calculations. */
  patient_text?: string | null
  /** Patient plan (INU-82): whether the patient sees the meal's values (on by default). Never values per food. */
  show_nutrition?: boolean
}

/** Everything the sheet edits for one plan. */
export interface Sheet {
  start_date: string
  end_date: string
  medication_weekday: number | null
  note: string
  meals: SheetMeal[]
}

// ---------------------------------------------------------------------------
// Totals: the same sums as the database view plan_version_totals, worked out here while she types
// ---------------------------------------------------------------------------

export interface Totals {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fibre_g: number
}

export interface DayTotals extends Totals {
  /** % of energy from protein, carbs and fat, at 4/4/9 kcal per gram; null without energy. */
  protein_pct: number | null
  carbs_pct: number | null
  fat_pct: number | null
}

const KEYS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g'] as const

/** Grams typed in a field: a positive number with up to one decimal (comma or dot), else null. */
export function readGrams(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(value) || value <= 0 || value >= 1_000_000) return null
  return Math.round(value * 10) / 10
}

/** Values of one line: food values per 100 g × grams / 100. A line without valid grams counts 0. */
export function itemTotals(item: SheetItem): Totals {
  const grams = readGrams(item.grams) ?? 0
  const out = {} as Totals
  for (const k of KEYS) out[k] = (item.food[k] * grams) / 100
  return out
}

function sum(list: Totals[]): Totals {
  const out = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 }
  for (const t of list) for (const k of KEYS) out[k] += t[k]
  return out
}

const round1 = (n: number) => Math.round(n * 10) / 10

function rounded(t: Totals): Totals {
  const out = {} as Totals
  for (const k of KEYS) out[k] = round1(t[k])
  return out
}

/** Subtotal of a meal, rounded to one decimal like the database view. */
export function mealTotals(meal: SheetMeal): Totals {
  return rounded(sum(meal.items.map(itemTotals)))
}

export const MICRONUTRIENTS = [
  { key: 'fibre_g', label: 'Fibra', unit: 'g' },
  { key: 'sugars_g', label: 'Açúcares', unit: 'g' },
  { key: 'saturated_fat_g', label: 'Gordura saturada', unit: 'g' },
  { key: 'calcium_mg', label: 'Cálcio', unit: 'mg' },
] as const

export type Micronutrient = (typeof MICRONUTRIENTS)[number]['key']

/** A day sum of a micronutrient: the known values, and how many foods on the sheet have no value for it. */
export interface MicroTotal {
  value: number
  unknown: number
}

/**
 * Day sums of the micronutrients the food base keeps (INU-85), rounded to one decimal. A food without a value counts
 * as unknown, never as 0, so the sheet can say the sum is incomplete.
 */
export function dayMicronutrients(meals: SheetMeal[]): Record<Micronutrient, MicroTotal> {
  const out = {} as Record<Micronutrient, MicroTotal>
  const items = meals.flatMap((m) => m.items)
  for (const { key } of MICRONUTRIENTS) {
    let value = 0
    let unknown = 0
    for (const i of items) {
      const per100 = i.food[key]
      if (per100 === null) unknown++
      else value += (per100 * (readGrams(i.grams) ?? 0)) / 100
    }
    out[key] = { value: round1(value), unknown }
  }
  return out
}

/** Total of the day with the share of energy from protein, carbs and fat (4/4/9 kcal per gram). */
export function dayTotals(meals: SheetMeal[]): DayTotals {
  const raw = sum(meals.flatMap((m) => m.items.map(itemTotals)))
  const pct = (grams: number, factor: number) => (raw.kcal > 0 ? Math.round((100 * grams * factor) / raw.kcal) : null)
  return {
    ...rounded(raw),
    protein_pct: pct(raw.protein_g, 4),
    carbs_pct: pct(raw.carbs_g, 4),
    fat_pct: pct(raw.fat_g, 9),
  }
}

/** The INSA source line shows when the plan uses a food from the INSA table, as imported or edited (INU-38). */
export function usesInsa(meals: SheetMeal[]): boolean {
  return meals.some((m) => m.items.some((i) => i.food.source === 'insa' || i.food.source === 'edited'))
}

// ---------------------------------------------------------------------------
// The patient plan (INU-79, INU-82): what the patient sees, built from the calculations and editable
// ---------------------------------------------------------------------------

const GRAMS_PT = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1, useGrouping: false })

/**
 * A food's name inside a sentence: "Peito de frango" becomes "peito de frango"; a first word in capitals
 * ("UHT", "SPAR") stays as it is.
 */
function inSentence(name: string): string {
  const text = name.trim()
  const first = text.split(/[\s,]/)[0]
  if (first.length > 1 && first === first.toUpperCase() && first !== first.toLowerCase()) return text
  return text.charAt(0).toLocaleLowerCase('pt-PT') + text.slice(1)
}

/**
 * The starting text of a meal, from its calculations: one line per food, in order, quantity before the food
 * ("100 g de peito de frango", "12,5 g de azeite"). Lines without valid grams are left out.
 */
export function mealText(meal: Pick<SheetMeal, 'items'>): string {
  return meal.items
    .flatMap((i) => {
      const grams = readGrams(i.grams)
      return grams === null ? [] : [`${GRAMS_PT.format(grams)} g de ${inSentence(i.food.name)}`]
    })
    .join('\n')
}

/** True while the professional has not edited the text: it then follows the calculations. */
export function followsCalculations(meal: SheetMeal): boolean {
  return meal.patient_text === null || meal.patient_text === undefined
}

/** The text the patient sees for a meal: the edited text, or the one generated from the calculations. */
export function patientText(meal: SheetMeal): string {
  return followsCalculations(meal) ? mealText(meal) : (meal.patient_text as string)
}

/** Editing the text keeps it: changing the calculations no longer touches it. */
export function editPatientText(meal: SheetMeal, text: string): SheetMeal {
  return { ...meal, patient_text: text }
}

/** "Atualizar a partir dos cálculos": the meal follows the calculations again. */
export function refreshFromCalculations(meal: SheetMeal): SheetMeal {
  return { ...meal, patient_text: null }
}

/** A time typed for a meal: "HH:MM" from 00:00 to 23:59, or empty. */
export function validTime(time: string | undefined): boolean {
  return !time || /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
}

/** "8h", "10h30", or empty: how the app and the PDF show the time. */
export function timeLabel(time: string | undefined): string {
  if (!time || !validTime(time)) return ''
  const [h, m] = time.split(':')
  return `${Number(h)}h${m === '00' ? '' : m}`
}

// ---------------------------------------------------------------------------
// Checking the sheet before saving
// ---------------------------------------------------------------------------

export type SheetErrors = Partial<Record<'start_date' | 'end_date' | 'medication_weekday' | 'meals' | 'times', string>> & {
  /** Keyed by the line's key. */
  grams?: Record<string, string>
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Checks dates, the medication day (GLP-1 only), meal names and grams. `others` are the patient's other plans:
 * plans never overlap (the database refuses it too).
 */
export function validateSheet(sheet: Sheet, onGlp1: boolean, others: Plan[]): SheetErrors {
  const errors: SheetErrors = {}
  if (!DATE.test(sheet.start_date)) errors.start_date = 'Escreva a data de início.'
  if (!DATE.test(sheet.end_date)) errors.end_date = 'Escreva a data de fim.'
  else if (!errors.start_date && sheet.end_date < sheet.start_date) errors.end_date = 'O fim não pode ser antes do início.'
  if (!errors.start_date && !errors.end_date) {
    const clash = others.find((p) => p.start_date <= sheet.end_date && sheet.start_date <= p.end_date)
    if (clash)
      errors.start_date = `Coincide com o plano de ${shortDate(clash.start_date)} a ${shortDate(clash.end_date, true)}.`
  }
  if (!onGlp1 && sheet.medication_weekday !== null) errors.medication_weekday = 'O dia da toma é só para pacientes com GLP-1.'
  if (sheet.meals.some((m) => !m.name.trim())) errors.meals = 'Dê um nome a cada refeição.'
  if (sheet.meals.some((m) => !validTime(m.time))) errors.times = 'Escreva a hora como 08:00.'
  const grams: Record<string, string> = {}
  for (const m of sheet.meals)
    for (const i of m.items) if (readGrams(i.grams) === null) grams[i.key] = 'Quantidade em gramas, maior que 0.'
  if (Object.keys(grams).length) errors.grams = grams
  return errors
}

export function hasErrors(errors: SheetErrors): boolean {
  return Object.keys(errors).length > 0
}

// ---------------------------------------------------------------------------
// Plans and versions
// ---------------------------------------------------------------------------

/** The plan running today; else the next one; else the last one. */
export function currentPlan(plans: Plan[], today: string): Plan | null {
  const running = plans.find((p) => p.start_date <= today && today <= p.end_date)
  if (running) return running
  const next = plans.filter((p) => p.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  if (next) return next
  return [...plans].sort((a, b) => b.end_date.localeCompare(a.end_date))[0] ?? null
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Dates offered for a new plan: it starts the day after the last plan ends (or today when that has passed),
 * and lasts as long as the last one (4 weeks without one). The professional can change both.
 */
export function newPlanDates(plans: Plan[], today: string): { start_date: string; end_date: string } {
  const last = [...plans].sort((a, b) => b.end_date.localeCompare(a.end_date))[0]
  if (!last) return { start_date: today, end_date: addDays(today, 27) }
  const after = addDays(last.end_date, 1)
  const start = after > today ? after : today
  return { start_date: start, end_date: addDays(start, daysBetween(last.start_date, last.end_date)) }
}

/**
 * A new plan starting on `start` while another runs then: that one ends the day before, so they never overlap.
 * Null when nothing needs to end (or when the other plan would start on or after `start`, which the professional
 * has to change by hand).
 */
export function planToEnd(plans: Plan[], start: string): { plan: Plan; end_date: string } | null {
  const running = plans.find((p) => p.start_date < start && start <= p.end_date)
  return running ? { plan: running, end_date: addDays(start, -1) } : null
}

/** The version the sheet works on: the newest one. */
export function workingVersion(versions: PlanVersion[]): PlanVersion | null {
  return [...versions].sort((a, b) => b.version - a.version)[0] ?? null
}

/** Published versions, newest first: the history. */
export function publishedHistory(versions: PlanVersion[]): PlanVersion[] {
  return versions.filter((v) => v.status === 'published').sort((a, b) => b.version - a.version)
}

/**
 * Saving edits a draft in place; editing a published version makes a new draft (version + 1), so every
 * published version stays as history.
 */
export function draftToSave(versions: PlanVersion[]): { id: string } | { version: number } {
  const working = workingVersion(versions)
  if (working && working.status === 'draft') return { id: working.id }
  return { version: (working?.version ?? 0) + 1 }
}

/** "Versão 2 · publicada a 16 nov 2026", "Versão 3 · rascunho por publicar", or "Ainda sem versão". */
export function versionLabel(versions: PlanVersion[]): string {
  const working = workingVersion(versions)
  if (!working) return 'Ainda sem versão guardada'
  if (working.status === 'draft') {
    const last = publishedHistory(versions)[0]
    return last
      ? `Versão ${working.version} · rascunho por publicar (a app mostra a versão ${last.version})`
      : `Versão ${working.version} · rascunho por publicar`
  }
  return `Versão ${working.version} · publicada a ${publishedOn(working)}`
}

export function publishedOn(v: PlanVersion): string {
  if (!v.published_at) return ''
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(v.published_at))
  return shortDate(day, true)
}

/** "A decorrer", "Começa a 5 jan", "Terminou a 30 nov": after the end date the app no longer shows it. */
export function planStateLabel(plan: Pick<Plan, 'start_date' | 'end_date'>, today: string): string {
  if (plan.start_date > today) return `Começa a ${shortDate(plan.start_date, plan.start_date.slice(0, 4) !== today.slice(0, 4))}`
  if (plan.end_date < today) return `Terminou a ${shortDate(plan.end_date, true)} · já não aparece na app`
  return 'A decorrer'
}

export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']

/** The first feedback day (INU-54): 8 days after the first consult, then every 7 days. */
export function feedbackDayLabel(firstConsult: string, today: string): string {
  const first = addDays(firstConsult, 8)
  const weekday = WEEKDAYS[new Date(`${first}T00:00:00Z`).getUTCDay()].toLowerCase()
  if (first >= today) return `O feedback semanal abre a ${shortDate(first, true)}, e depois de 7 em 7 dias (${weekday}).`
  return `O feedback semanal abre de 7 em 7 dias a contar da primeira consulta (${weekday}).`
}

/** Values shown on the sheet: kcal without decimals, grams with one. */
const ONE = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const NONE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 })

export function formatValue(key: keyof Totals, value: number): string {
  return key === 'kcal' ? NONE.format(value) : ONE.format(value)
}

/** "450 kcal · proteína 20,0 g · hidratos 50,0 g · gordura 10,0 g": a meal's totals for the patient, never per food. */
export function mealValuesLabel(meal: SheetMeal): string {
  const t = mealTotals(meal)
  return [
    `${formatValue('kcal', t.kcal)} kcal`,
    `proteína ${formatValue('protein_g', t.protein_g)} g`,
    `hidratos ${formatValue('carbs_g', t.carbs_g)} g`,
    `gordura ${formatValue('fat_g', t.fat_g)} g`,
  ].join(' · ')
}
