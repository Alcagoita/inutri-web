// The "Consultas" tab (INU-91, decision INU-89): at each consult, private notes and the goals set, and the review of
// earlier goals. Pure rules, so they can be tested without a server. Made-up data only in tests.
// Notes are health data: only the patient's professional sees them, and they never reach the app. Goals are read by
// the patient in the app (Hábitos, "Os teus objetivos"). Works for every app status, "Sem app" included.
import { shortDate } from '../patients/model'

/** The brand's three states (never red, never a fail): Correu bem · A construir · Ficou para a próxima. */
export type GoalReview = 'went_well' | 'building' | 'next_time'

export const REVIEWS: GoalReview[] = ['went_well', 'building', 'next_time']

export const REVIEW_LABEL: Record<GoalReview, string> = {
  went_well: 'Correu bem',
  building: 'A construir',
  next_time: 'Ficou para a próxima',
}

/** A private note of one consult (table `clinical_notes`). */
export interface ConsultNote {
  id: string
  consult_date: string
  text: string
  created_at: string
}

/** A goal set at one consult (table `consult_goals`). */
export interface ConsultGoal {
  id: string
  consult_date: string
  text: string
  position: number
  review: GoalReview | null
  reviewed_on: string | null
  created_at: string
}

/** One consult of the history: everything written or reviewed on that day. */
export interface Consult {
  date: string
  notes: ConsultNote[]
  /** The goals set at this consult, in their order. */
  goals: ConsultGoal[]
  /** Earlier goals reviewed at this consult. */
  reviewed: ConsultGoal[]
}

const byGoalOrder = (a: ConsultGoal, b: ConsultGoal) => a.consult_date.localeCompare(b.consult_date) || a.position - b.position

/** The history: one entry per day with a note, a goal or a review, newest first. */
export function consultHistory(notes: ConsultNote[], goals: ConsultGoal[]): Consult[] {
  const days = new Map<string, Consult>()
  const day = (date: string) => {
    let c = days.get(date)
    if (!c) days.set(date, (c = { date, notes: [], goals: [], reviewed: [] }))
    return c
  }
  for (const n of notes) day(n.consult_date).notes.push(n)
  for (const g of [...goals].sort(byGoalOrder)) {
    day(g.consult_date).goals.push(g)
    if (g.reviewed_on) day(g.reviewed_on).reviewed.push(g)
  }
  for (const c of days.values()) c.notes.sort((a, b) => a.created_at.localeCompare(b.created_at))
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date))
}

/** The goals still to review at a consult on `date`: set at an earlier consult and not reviewed yet, oldest first. */
export function goalsToReview(goals: ConsultGoal[], date: string): ConsultGoal[] {
  return goals.filter((g) => g.review === null && g.consult_date < date).sort(byGoalOrder)
}

/** "16 nov 2026", or "1 set 2026 · primeira consulta". */
export function consultLabel(date: string, firstConsult: string): string {
  const day = shortDate(date, true)
  return date === firstConsult ? `${day} · primeira consulta` : day
}

// ---------------------------------------------------------------------------
// A new consult
// ---------------------------------------------------------------------------

export interface ReviewChoice {
  /** null: not reviewed at this consult; it stays to review at the next one. */
  review: GoalReview | null
  /** Keep the goal for the new consult (only a reviewed goal). */
  keep: boolean
}

export interface ConsultDraft {
  date: string
  notes: string
  /** The goals typed for this consult, blank lines ignored. */
  goals: string[]
  /** By goal id, for the goals shown to review. */
  reviews: Record<string, ReviewChoice>
}

/** What saving a new consult writes. */
export interface ConsultPlan {
  date: string
  note: string | null
  /** New `consult_goals` rows: the kept goals first, then the typed ones. */
  goals: { text: string; position: number }[]
  reviews: { id: string; review: GoalReview }[]
}

export type ConsultErrors = Partial<Record<'date' | 'form', string>>

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function emptyDraft(today: string): ConsultDraft {
  return { date: today, notes: '', goals: [''], reviews: {} }
}

/**
 * Checks a new consult and says what to write. The date is not after today; there is something to save (a note, a
 * goal or a review). Only the goals shown to review on that date can be reviewed; a goal is kept only when reviewed.
 * New goals continue the order of the goals already set on that day.
 */
export function planConsult(
  draft: ConsultDraft,
  goals: ConsultGoal[],
  today: string,
): { plan: ConsultPlan } | { errors: ConsultErrors } {
  if (!DATE.test(draft.date)) return { errors: { date: 'Escreva a data da consulta.' } }
  if (draft.date > today) return { errors: { date: 'A data não pode ser depois de hoje.' } }

  const reviews: ConsultPlan['reviews'] = []
  const kept: string[] = []
  for (const g of goalsToReview(goals, draft.date)) {
    const choice = draft.reviews[g.id]
    if (!choice?.review) continue
    reviews.push({ id: g.id, review: choice.review })
    if (choice.keep) kept.push(g.text)
  }
  const typed = draft.goals.map((t) => t.trim()).filter(Boolean)
  const note = draft.notes.trim() || null
  if (!note && !typed.length && !reviews.length)
    return { errors: { form: 'Escreva uma nota, um objetivo ou reveja um objetivo anterior.' } }

  const start = goals.filter((g) => g.consult_date === draft.date).reduce((n, g) => Math.max(n, g.position + 1), 0)
  return {
    plan: {
      date: draft.date,
      note,
      goals: [...kept, ...typed].map((text, i) => ({ text, position: start + i })),
      reviews,
    },
  }
}

export function validateNote(date: string, text: string, today: string): Partial<Record<'date' | 'text', string>> {
  const errors: Partial<Record<'date' | 'text', string>> = {}
  if (!DATE.test(date)) errors.date = 'Escreva a data da consulta.'
  else if (date > today) errors.date = 'A data não pode ser depois de hoje.'
  if (!text.trim()) errors.text = 'Escreva a nota.'
  return errors
}
