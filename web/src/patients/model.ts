// Patients list (INU-7): pure rules, so they can be tested without a server. Made-up data only in tests.

/** `no_app`: a patient followed without the app, who may have no email (INU-48, INU-50). */
export type AppStatus = 'no_app' | 'invited' | 'active' | 'deactivated'

export interface Patient {
  id: string
  name: string
  /** Null for a patient without the app who has no email (INU-50). */
  email: string | null
  on_glp1: boolean
  status: AppStatus
  invited_at: string | null
  activated_at: string | null
  /** YYYY-MM-DD, or null when not booked. */
  next_consult_date: string | null
}

export interface PlanSpan {
  patient_id: string
  start_date: string
  end_date: string
}

/** A confirmed weight (kg). */
export interface Weight {
  patient_id: string
  measured_on: string
  value: number
}

/** A sent weekly feedback. */
export interface FeedbackMark {
  patient_id: string
  submitted_at: string
  read_at: string | null
}

export interface PatientRow extends Patient {
  /** The plan running today; else the next one; else the last one. */
  plan: { start: string; end: string } | null
  /** Days until the running plan ends, when that is 7 days or less. */
  planEndsInDays: number | null
  /** Confirmed weights, oldest first. */
  weights: number[]
  feedbackCount: number
  lastFeedbackAt: string | null
  unreadFeedback: number
}

/** "Plano a terminar": the running plan ends in the next 7 days. */
export const ENDING_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Today in Lisbon, as YYYY-MM-DD. */
export function lisbonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(now)
}

function choosePlan(plans: PlanSpan[], today: string): PlanSpan | null {
  const running = plans.find((p) => p.start_date <= today && today <= p.end_date)
  if (running) return running
  const next = plans.filter((p) => p.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  if (next) return next
  return [...plans].sort((a, b) => b.end_date.localeCompare(a.end_date))[0] ?? null
}

function groupBy<T extends { patient_id: string }>(list: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of list) out.set(item.patient_id, [...(out.get(item.patient_id) ?? []), item])
  return out
}

/** Puts together one row per patient for the list. */
export function buildRows(
  patients: Patient[],
  plans: PlanSpan[],
  weights: Weight[],
  feedback: FeedbackMark[],
  today: string,
): PatientRow[] {
  const plansBy = groupBy(plans)
  const weightsBy = groupBy(weights)
  const feedbackBy = groupBy(feedback)
  return patients.map((p) => {
    const plan = choosePlan(plansBy.get(p.id) ?? [], today)
    const running = plan && plan.start_date <= today && today <= plan.end_date
    const left = running ? daysBetween(today, plan.end_date) : null
    const sent = (feedbackBy.get(p.id) ?? []).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
    return {
      ...p,
      plan: plan ? { start: plan.start_date, end: plan.end_date } : null,
      planEndsInDays: left !== null && left <= ENDING_DAYS ? left : null,
      weights: (weightsBy.get(p.id) ?? [])
        .sort((a, b) => a.measured_on.localeCompare(b.measured_on))
        .map((w) => w.value),
      feedbackCount: sent.length,
      lastFeedbackAt: sent.at(-1)?.submitted_at ?? null,
      unreadFeedback: sent.filter((f) => f.read_at === null).length,
    }
  })
}

export type PatientFilter = 'all' | 'glp1' | 'no-glp1' | 'unread' | 'ending'

export const FILTER_LABEL: Record<PatientFilter, string> = {
  all: 'Todos',
  glp1: 'Com GLP-1',
  'no-glp1': 'Sem GLP-1',
  unread: 'Feedback por ler',
  ending: 'Plano a terminar',
}

const MATCHES: Record<PatientFilter, (r: PatientRow) => boolean> = {
  all: () => true,
  glp1: (r) => r.on_glp1,
  'no-glp1': (r) => !r.on_glp1,
  unread: (r) => r.unreadFeedback > 0,
  ending: (r) => r.planEndsInDays !== null,
}

export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

const BY_NAME = new Intl.Collator('pt-PT', { sensitivity: 'base' })

/** Search by name or email (every word, accents ignored), then the chosen filter, sorted by name. */
export function filterPatients(rows: PatientRow[], query: string, filter: PatientFilter): PatientRow[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return rows
    .filter((r) => MATCHES[filter](r))
    .filter((r) => {
      const text = normalize(`${r.name} ${r.email ?? ''}`)
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => BY_NAME.compare(a.name, b.name))
}

export function countBy(rows: PatientRow[], filter: PatientFilter): number {
  return rows.filter(MATCHES[filter]).length
}

// ---------------------------------------------------------------------------
// Texts shown in the list
// ---------------------------------------------------------------------------

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function parts(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return { y, m, d }
}

/** "7 dez", or "7 dez 2027" when `withYear`. */
export function shortDate(date: string, withYear = false): string {
  const { y, m, d } = parts(date)
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`
}

export function groupLabel(onGlp1: boolean): string {
  return onGlp1 ? 'Com GLP-1' : 'Sem GLP-1'
}

/** "1 set – 15 dez 2026"; the start shows its year only when it differs. */
export function planLabel(plan: PatientRow['plan']): string {
  if (!plan) return 'Ainda sem plano'
  const sameYear = plan.start.slice(0, 4) === plan.end.slice(0, 4)
  return `${shortDate(plan.start, !sameYear)} – ${shortDate(plan.end, true)}`
}

/** The note for a plan ending soon. */
export function endingLabel(days: number | null): string | null {
  if (days === null) return null
  const when = days === 0 ? 'Acaba hoje' : days === 1 ? 'Acaba amanhã' : `Acaba em ${days} dias`
  return `${when} · marque também a próxima consulta`
}

export function nextConsultLabel(date: string | null, today: string): string {
  if (!date) return 'Por marcar'
  return shortDate(date, date.slice(0, 4) !== today.slice(0, 4))
}

const KG = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Change since the first confirmed weight, e.g. "−6,3 kg". A trend, never a score. */
export function weightChangeLabel(weights: number[]): string {
  if (weights.length < 2) return '—'
  const change = Math.round((weights.at(-1)! - weights[0]) * 10) / 10
  const sign = change > 0 ? '+' : change < 0 ? '−' : ''
  return `${sign}${KG.format(Math.abs(change))} kg`
}

/** "hoje", "ontem", "há 3 dias", "há 2 semanas", else the date. */
export function relativeDay(at: string, today: string): string {
  const days = daysBetween(lisbonToday(new Date(at)), today)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'ontem'
  if (days < 7) return `há ${days} dias`
  const weeks = Math.floor(days / 7)
  if (weeks === 1) return 'há 1 semana'
  if (weeks < 5) return `há ${weeks} semanas`
  return shortDate(lisbonToday(new Date(at)), true)
}

export function feedbackLabel(row: PatientRow, today: string): string {
  if (!row.lastFeedbackAt) return '—'
  const when = relativeDay(row.lastFeedbackAt, today)
  return row.unreadFeedback > 0 ? `Por ler · ${when}` : `Semana ${row.feedbackCount} · ${when}`
}

export const APP_STATUS_LABEL: Record<AppStatus, string> = {
  no_app: 'Sem app',
  invited: 'Convite enviado',
  active: 'Ativa',
  deactivated: 'Desativada',
}

/** Polyline points for the weight trend, in a `width` × `height` box with 2 px of margin. */
export function sparkPoints(values: number[], width: number, height: number): string {
  if (values.length < 2) return ''
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const step = (width - 4) / (values.length - 1)
  return values
    .map((v, i) => `${Math.round((2 + i * step) * 10) / 10},${Math.round((2 + ((max - v) / span) * (height - 4)) * 10) / 10}`)
    .join(' ')
}

// ---------------------------------------------------------------------------
// Access to the app
// ---------------------------------------------------------------------------

/** Reactivating gives back the status she had: active if she had set her password, else invited. */
export function reactivatedStatus(patient: Pick<Patient, 'activated_at'>): AppStatus {
  return patient.activated_at ? 'active' : 'invited'
}

// ---------------------------------------------------------------------------
// The patient form
// ---------------------------------------------------------------------------

export interface PatientForm {
  name: string
  email: string
  group: '' | 'glp1' | 'no-glp1'
  next_consult_date: string
}

export interface PatientDraft {
  name: string
  email: string
  on_glp1: boolean
  next_consult_date: string | null
}

export const EMPTY_FORM: PatientForm = { name: '', email: '', group: '', next_consult_date: '' }

export function formFromPatient(p: Patient): PatientForm {
  return { name: p.name, email: p.email ?? '', group: p.on_glp1 ? 'glp1' : 'no-glp1', next_consult_date: p.next_consult_date ?? '' }
}

export type FormErrors = Partial<Record<keyof PatientForm, string>>

/** Checks the form; returns the draft to save, or what to fix. */
export function validatePatient(form: PatientForm): { draft: PatientDraft } | { errors: FormErrors } {
  const errors: FormErrors = {}
  const name = form.name.trim().replace(/\s+/g, ' ')
  const email = form.email.trim().toLowerCase()
  if (!name) errors.name = 'Escreva o nome.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Escreva um email válido.'
  if (!form.group) errors.group = 'Escolha o grupo.'
  if (form.next_consult_date && !/^\d{4}-\d{2}-\d{2}$/.test(form.next_consult_date))
    errors.next_consult_date = 'Data inválida.'
  if (Object.keys(errors).length) return { errors }
  return {
    draft: { name, email, on_glp1: form.group === 'glp1', next_consult_date: form.next_consult_date || null },
  }
}
