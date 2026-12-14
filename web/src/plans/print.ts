// The plan PDF (INU-52; the patient plan since INU-82; the "Plano alimentar" design since INU-83 and INU-114): what goes on paper
// or in the PDF, built from the sheet. Pure, so it can be tested without a browser. Made-up data only in tests.
// Only the patient plan, the patient's name and the next consult: never the calculations, values per food or the
// clinical record.
import { INSA_SOURCE } from '../foods/insa'
import { mealValuesLabel, patientText, timeLabel, usesInsa, type Sheet } from './model'

export type MealIcon = 'sun' | 'apple' | 'plate' | 'cookie' | 'moon' | 'cutlery'

/** A meal of the patient plan (INU-82): never the calculations, never values per food. */
export interface PrintMeal {
  key: string
  name: string
  /** "8h", "10h30", or empty. */
  time: string
  /** The icon under the time, from the meal's name. */
  icon: MealIcon
  /** The patient plan's text, one line each. */
  lines: string[]
  /** The meal's totals when the professional shows them to the patient, else null. */
  values: string | null
}

/** Who signs the plan: her name and the contacts from her profile (INU-82). Missing ones are left out. */
export interface PrintProfessional {
  name: string | null
  license_number?: string | null
  phone?: string | null
  email?: string | null
}

export interface PrintPlan {
  patient: string
  /** The day the plan is printed: "4 de dezembro de 2026". */
  date: string
  /** "15 de janeiro de 2027", or null when there is no consult booked from today on. */
  nextConsult: string | null
  meals: PrintMeal[]
  note: string | null
  /** Her name in text, until the signature image arrives. */
  signature: string | null
  /** Under her name on the cover: licence number, phone and email, or null when she has none of them. */
  contacts: string | null
  /** The footer on the inner pages: name, licence number, phone and email. */
  footer: string
  source: string | null
}

const GRAMS = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })
const LONG = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export const gramsLabel = (grams: number) => `${GRAMS.format(grams)} g`

/** "4 de dezembro de 2026" */
export function longDate(date: string): string {
  return LONG.format(new Date(`${date}T00:00:00Z`))
}

const clean = (value: string | null | undefined) => value?.trim() || null

// In this order: "Pequeno-almoço" also has "almoço" in it, and "Lanche da manhã" is the mid-morning meal.
const MEAL_ICONS: [RegExp, MealIcon][] = [
  [/\bpequeno[\s-]+almoco\b/, 'sun'],
  [/\bmanha\b/, 'apple'],
  [/\blanche\b/, 'cookie'],
  [/\balmoco\b/, 'plate'],
  [/\bjantar\b/, 'moon'],
]

/** The icon of a meal, by its name, whatever the capitals and accents; cutlery for any other name. */
export function mealIcon(name: string): MealIcon {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return MEAL_ICONS.find(([words]) => words.test(plain))?.[1] ?? 'cutlery'
}

/** "Cédula profissional 0000N · 910 000 000 · teste@example.com", without the missing parts; null without any. */
export function contactLine(professional: PrintProfessional | null): string | null {
  const license = clean(professional?.license_number)
  const parts = [license && `Cédula profissional ${license}`, clean(professional?.phone), clean(professional?.email)]
  return parts.filter(Boolean).join(' · ') || null
}

/** "Dra. Teste · Cédula profissional 0000N · 910 000 000 · teste@example.com", without the missing parts. */
export function footerLine(professional: PrintProfessional | null): string {
  return [clean(professional?.name) ?? 'Nutricionista', contactLine(professional)].filter(Boolean).join(' · ')
}

/**
 * Builds the plan PDF from the patient plan on the sheet (draft or published, any app status): a cover, "O teu dia"
 * with one card per meal (time, name, text and, when shown, the meal's totals) and her note at the end. Meals
 * without a name or a text are left out.
 */
export function printPlan(
  sheet: Sheet,
  patient: { name: string; next_consult_date?: string | null },
  professional: PrintProfessional | null,
  today: string,
): PrintPlan {
  const meals = sheet.meals
    .map((m) => ({
      key: m.key,
      name: m.name.trim(),
      time: timeLabel(m.time),
      icon: mealIcon(m.name),
      lines: patientText(m)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      values: m.show_nutrition === false ? null : mealValuesLabel(m),
    }))
    .filter((m) => m.name && m.lines.length > 0)
  const next = patient.next_consult_date
  return {
    patient: patient.name.trim(),
    date: longDate(today),
    // A past consult is not the next one.
    nextConsult: next && next >= today ? longDate(next) : null,
    meals,
    note: sheet.note.trim() || null,
    signature: clean(professional?.name),
    contacts: contactLine(professional),
    footer: footerLine(professional),
    // The source line goes with the values: only when a meal whose values are shown uses an INSA food.
    source: usesInsa(sheet.meals.filter((m) => m.show_nutrition !== false && m.name.trim())) ? INSA_SOURCE : null,
  }
}
