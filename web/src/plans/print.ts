// The printable plan (INU-52): what goes on paper or in the PDF, built from the sheet. Pure, so it can be tested
// without a browser. Made-up data only in tests. Only the plan and the patient's name: never the clinical record.
import { INSA_SOURCE } from '../foods/insa'
import { shortDate } from '../patients/model'
import { mealValuesLabel, patientText, timeLabel, usesInsa, type Sheet } from './model'

/** A meal of the patient plan (INU-82): never the calculations, never values per food. */
export interface PrintMeal {
  key: string
  name: string
  /** "8h", "10h30", or empty. */
  time: string
  /** The patient plan's text, one line each. */
  lines: string[]
  /** The meal's totals when the professional shows them to the patient, else null. */
  values: string | null
}

export interface PrintPlan {
  title: string
  patient: string
  /** "1 dez 2026 a 28 dez 2026" */
  period: string
  meals: PrintMeal[]
  note: string | null
  professional: string | null
  /** "4 de dezembro de 2026" */
  date: string
  source: string | null
}

const GRAMS = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })
const LONG = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export const gramsLabel = (grams: number) => `${GRAMS.format(grams)} g`

/** "4 de dezembro de 2026" */
export function longDate(date: string): string {
  return LONG.format(new Date(`${date}T00:00:00Z`))
}

/**
 * Builds the printed plan from the patient plan on the sheet (draft or published, any app status): per meal, the
 * time, the text and, when shown, the meal's totals. Meals without a name or a text are left out.
 */
export function printPlan(
  sheet: Sheet,
  patient: { name: string },
  professional: string | null,
  today: string,
): PrintPlan {
  const meals = sheet.meals
    .map((m) => ({
      key: m.key,
      name: m.name.trim(),
      time: timeLabel(m.time),
      lines: patientText(m)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      values: m.show_nutrition === false ? null : mealValuesLabel(m),
    }))
    .filter((m) => m.name && m.lines.length > 0)
  const sameYear = sheet.start_date.slice(0, 4) === sheet.end_date.slice(0, 4)
  return {
    title: `Plano alimentar de ${patient.name.trim()}`,
    patient: patient.name.trim(),
    period: `${shortDate(sheet.start_date, !sameYear)} a ${shortDate(sheet.end_date, true)}`,
    meals,
    note: sheet.note.trim() || null,
    professional: professional?.trim() || null,
    date: longDate(today),
    // The source line goes with the values: only when a meal whose values are shown uses an INSA food.
    source: usesInsa(sheet.meals.filter((m) => m.show_nutrition !== false && m.name.trim())) ? INSA_SOURCE : null,
  }
}
