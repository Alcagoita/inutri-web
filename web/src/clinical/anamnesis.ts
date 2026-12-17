// The anamnesis by sections and the usual food day (INU-102, decided in INU-100): pure rules, tested without a
// server. Part of the private clinical record: only the patient's professional sees it, and it never reaches the app
// or the PDF. Made-up data only in tests.
import { isTime, normalizeTime } from '../time/model'

export type SectionKey =
  | 'clinical_history'
  | 'medication'
  | 'allergies'
  | 'weight_history'
  | 'eating_habits'
  | 'usual_day'
  | 'lifestyle'
  | 'digestive'
  | 'womens_health'
  | 'motivation_goals'

export interface SectionField {
  key: string
  label: string
  rows: number
  /** `glp1_since` is a date (YYYY-MM-DD). */
  date?: boolean
}

/** The sections and their fields, in the order of docs/modelo-de-dados.md (inutri). The database refuses other keys. */
export const SECTIONS: readonly { key: SectionKey; label: string; fields: readonly SectionField[] }[] = [
  {
    key: 'clinical_history',
    label: 'História clínica',
    fields: [
      { key: 'conditions', label: 'Antecedentes e diagnósticos', rows: 3 },
      { key: 'surgeries', label: 'Cirurgias', rows: 2 },
      { key: 'family_history', label: 'Antecedentes familiares', rows: 2 },
      { key: 'lab_results', label: 'Análises recentes', rows: 2 },
    ],
  },
  {
    key: 'medication',
    label: 'Medicação e suplementos',
    fields: [
      { key: 'medication', label: 'Medicação habitual', rows: 3 },
      { key: 'supplements', label: 'Suplementos', rows: 2 },
      { key: 'glp1_name', label: 'GLP-1: qual', rows: 1 },
      { key: 'glp1_since', label: 'GLP-1: desde', rows: 1, date: true },
      { key: 'glp1_effects', label: 'GLP-1: efeitos', rows: 2 },
    ],
  },
  {
    key: 'allergies',
    label: 'Alergias e intolerâncias',
    fields: [
      { key: 'allergies', label: 'Alergias', rows: 2 },
      { key: 'intolerances', label: 'Intolerâncias', rows: 2 },
    ],
  },
  { key: 'weight_history', label: 'História do peso', fields: [{ key: 'history', label: 'História do peso', rows: 3 }] },
  {
    key: 'eating_habits',
    label: 'Hábitos alimentares',
    fields: [
      { key: 'meal_times', label: 'Horários das refeições', rows: 2 },
      { key: 'appetite', label: 'Apetite', rows: 2 },
      { key: 'preferences', label: 'Preferências', rows: 2 },
      { key: 'aversions', label: 'Aversões', rows: 2 },
      { key: 'snacking', label: 'Petiscar', rows: 2 },
      { key: 'eating_out', label: 'Refeições fora de casa', rows: 2 },
      { key: 'who_cooks', label: 'Quem cozinha', rows: 1 },
      { key: 'notes', label: 'Notas', rows: 3 },
    ],
  },
  {
    key: 'usual_day',
    label: 'Dia alimentar habitual',
    fields: [
      { key: 'snacks', label: 'Petiscos entre refeições', rows: 2 },
      { key: 'weekend', label: 'Diferenças ao fim de semana', rows: 2 },
    ],
  },
  {
    key: 'lifestyle',
    label: 'Estilo de vida',
    fields: [
      { key: 'sleep', label: 'Sono', rows: 2 },
      { key: 'stress', label: 'Stress', rows: 2 },
      { key: 'physical_activity', label: 'Atividade física', rows: 2 },
      { key: 'alcohol', label: 'Álcool', rows: 1 },
      { key: 'tobacco', label: 'Tabaco', rows: 1 },
    ],
  },
  { key: 'digestive', label: 'Sintomas digestivos', fields: [{ key: 'symptoms', label: 'Sintomas digestivos', rows: 3 }] },
  { key: 'womens_health', label: 'Saúde da mulher', fields: [{ key: 'notes', label: 'Notas', rows: 3 }] },
  {
    key: 'motivation_goals',
    label: 'Motivação e objetivos',
    fields: [
      { key: 'motivation', label: 'Motivação', rows: 2 },
      { key: 'goals', label: 'Objetivos', rows: 3 },
    ],
  },
]

/** One row of `anamnesis_sections`. A section without a row is blank. */
export interface AnamnesisSection {
  section: SectionKey
  content: Record<string, string>
  updated_at: string
  updated_by: 'professional' | 'patient'
  patient_filled_at: string | null
}

/** One row of `usual_day_meals`. `time` comes from the database as "HH:MM:SS". */
export interface UsualDayMeal {
  id: string
  position: number
  name: string
  time: string | null
  place: string | null
  foods: string | null
  drinks: string | null
  filled_by: 'professional' | 'patient'
  updated_at: string
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export type SectionForm = Record<string, string>

export function sectionFields(section: SectionKey): readonly SectionField[] {
  return SECTIONS.find((s) => s.key === section)!.fields
}

/** Every field of the section, blank when the row or the key is missing. */
export function sectionToForm(section: SectionKey, row: AnamnesisSection | undefined): SectionForm {
  return Object.fromEntries(sectionFields(section).map((f) => [f.key, row?.content[f.key] ?? '']))
}

/** The content to save: trimmed, and only the fields with text (a blank field is no key). */
export function formToContent(section: SectionKey, form: SectionForm): Record<string, string> {
  const content: Record<string, string> = {}
  for (const f of sectionFields(section)) {
    const text = (form[f.key] ?? '').trim()
    if (text) content[f.key] = text
  }
  return content
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Only the GLP-1 start date can be wrong: a real date, not in the future. */
export function validateSection(section: SectionKey, form: SectionForm, today: string): string | null {
  if (section !== 'medication') return null
  const since = (form.glp1_since ?? '').trim()
  if (!since) return null
  const [y, m, d] = since.split('-').map(Number)
  const real = DATE.test(since) && new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d
  if (!real) return 'GLP-1: data inválida.'
  if (since > today) return 'GLP-1: a data não pode ser no futuro.'
  return null
}

/** "15/12/2026", the day in Lisbon of a database timestamp. */
export function dayPt(timestamp: string): string {
  return new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', day: '2-digit', month: '2-digit', year: 'numeric' }).format(
    new Date(timestamp),
  )
}

/**
 * What the section's header says: the date of its last change (for the usual day, the latest of the section and its
 * meals), and "Preenchido pela paciente em <data>" while the patient's answers are in it. Blank: no row and no meal.
 */
export function sectionStamp(
  row: AnamnesisSection | undefined,
  meals: readonly Pick<UsualDayMeal, 'updated_at'>[] = [],
): { changed: string | null; patient: string | null } {
  const times = [row?.updated_at, ...meals.map((m) => m.updated_at)].filter((t): t is string => !!t)
  const latest = times.reduce<string | null>((a, t) => (a === null || Date.parse(t) > Date.parse(a) ? t : a), null)
  return {
    changed: latest ? `Alterado em ${dayPt(latest)}` : null,
    patient: row?.patient_filled_at ? `Preenchido pela paciente em ${dayPt(row.patient_filled_at)}` : null,
  }
}

// ---------------------------------------------------------------------------
// The usual food day, one line per meal
// ---------------------------------------------------------------------------

export interface MealForm {
  /** Missing for a meal not saved yet. */
  id?: string
  name: string
  time: string
  place: string
  foods: string
  drinks: string
  filled_by?: 'professional' | 'patient'
}

export const NEW_MEAL: MealForm = { name: '', time: '', place: '', foods: '', drinks: '' }

export function mealsToForm(meals: readonly UsualDayMeal[]): MealForm[] {
  return [...meals]
    .sort((a, b) => a.position - b.position)
    .map((m) => ({
      id: m.id,
      name: m.name,
      time: m.time ? m.time.slice(0, 5) : '',
      place: m.place ?? '',
      foods: m.foods ?? '',
      drinks: m.drinks ?? '',
      filled_by: m.filled_by,
    }))
}

export interface MealRow {
  id?: string
  position: number
  name: string
  time: string | null
  place: string | null
  foods: string | null
  drinks: string | null
}

export interface MealsPlan {
  /** In the order of the day, positions from 1. A row with an id is updated, one without is added. */
  save: MealRow[]
  /** Ids of saved meals that were taken out. */
  remove: string[]
}

/**
 * What to save from the lines on screen. A line left completely blank is dropped; a line with no name is called
 * "Refeição", like a meal the patient describes without naming it (INU-101). A time is HH:MM.
 */
export function planMeals(saved: readonly Pick<UsualDayMeal, 'id'>[], lines: readonly MealForm[]): MealsPlan | { errors: Record<number, string> } {
  const errors: Record<number, string> = {}
  const save: MealRow[] = []
  lines.forEach((line, i) => {
    const t = {
      name: line.name.trim(),
      time: normalizeTime(line.time),
      place: line.place.trim(),
      foods: line.foods.trim(),
      drinks: line.drinks.trim(),
    }
    if (!Object.values(t).some(Boolean)) return
    if (t.time && !isTime(t.time)) {
      errors[i] = 'Hora no formato HH:MM (por exemplo 08:30).'
      return
    }
    save.push({
      ...(line.id ? { id: line.id } : {}),
      position: save.length + 1,
      name: t.name || 'Refeição',
      time: t.time || null,
      place: t.place || null,
      foods: t.foods || null,
      drinks: t.drinks || null,
    })
  })
  if (Object.keys(errors).length) return { errors }
  const kept = new Set(save.map((m) => m.id).filter(Boolean))
  return { save, remove: saved.map((m) => m.id).filter((id) => !kept.has(id)) }
}
