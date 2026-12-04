// The printable plan (INU-52): what goes on paper or in the PDF, built from the sheet. Pure, so it can be tested
// without a browser. Made-up data only in tests. Only the plan and the patient's name: never the clinical record.
import { INSA_SOURCE } from '../foods/insa'
import { shortDate } from '../patients/model'
import { readGrams, usesInsa, type Sheet } from './model'

export interface PrintLine {
  key: string
  food: string
  /** "120 g" */
  grams: string
}

export interface PrintMeal {
  key: string
  name: string
  lines: PrintLine[]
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
 * Builds the printed plan from what is on the sheet (draft or published, any app status).
 * Lines without valid grams and meals left empty are left out, so the paper shows only what is complete.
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
      lines: m.items.flatMap((i) => {
        const grams = readGrams(i.grams)
        return grams === null ? [] : [{ key: i.key, food: i.food.name, grams: gramsLabel(grams) }]
      }),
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
    source: usesInsa(sheet.meals) ? INSA_SOURCE : null,
  }
}
