// A patient's page (INU-8): pure rules for the header and the summary, so they can be tested without a server.
// It works the same for every app status, "Sem app" included (INU-48): nothing here needs her to use the app.
// Trends compare a patient only with herself, never with others (CLAUDE.md, brand and tone).
import { APP_STATUS_LABEL, daysBetween, planLabel, relativeDay, shortDate, type ActivityLevel, type AppStatus } from './model'

export interface PatientDetail {
  id: string
  name: string
  /** Null for a patient without the app who has no email (INU-50). */
  email: string | null
  on_glp1: boolean
  status: AppStatus
  invited_at: string | null
  activated_at: string | null
  /** YYYY-MM-DD, required: the weeks of the feedback count from it (INU-54). */
  first_consult_date: string
  /** YYYY-MM-DD, or null when not booked. */
  next_consult_date: string | null
  /** Set only by the professional, for every app status; null while "Por definir" (INU-68). */
  activity_level: ActivityLevel | null
}

/** A confirmed measurement shown in the summary. Weight in kg, waist in cm. */
export interface Measure {
  measured_on: string
  kind: 'weight' | 'waist'
  value: number
}

export interface Dose {
  taken_on: string
  medication: string
  dose_mg: number
}

/** A sent weekly feedback. */
export interface SentFeedback {
  week_start: string
  submitted_at: string
}

export interface PatientPageData {
  patient: PatientDetail
  plans: { start_date: string; end_date: string }[]
  measures: Measure[]
  doses: Dose[]
  feedback: SentFeedback[]
  /** From her private clinical record (INU-88); website only, never the app. */
  target_weight_kg?: number | null
}


/** "Ativa desde 1 set", "Convidada a 2 dez", "Sem app", "Desativada". Dates in Lisbon. */
export function statusLine(p: Pick<PatientDetail, 'status' | 'invited_at' | 'activated_at'>, today: string): string {
  const on = (at: string) => shortDate(lisbon(at), lisbon(at).slice(0, 4) !== today.slice(0, 4))
  if (p.status === 'active' && p.activated_at) return `Ativa desde ${on(p.activated_at)}`
  if (p.status === 'invited' && p.invited_at) return `Convidada a ${on(p.invited_at)}`
  return APP_STATUS_LABEL[p.status]
}

function lisbon(at: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(at))
}

/** "Plano ativo · 1 set – 15 dez 2026"; else the next one; else the last one; else "Ainda sem plano". */
export function planLine(plans: PatientPageData['plans'], today: string): string {
  const running = plans.find((p) => p.start_date <= today && today <= p.end_date)
  if (running) return `Plano ativo · ${planLabel({ start: running.start_date, end: running.end_date })}`
  const next = plans.filter((p) => p.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  if (next) return `Próximo plano · ${planLabel({ start: next.start_date, end: next.end_date })}`
  const last = [...plans].sort((a, b) => b.end_date.localeCompare(a.end_date))[0]
  if (last) return `Último plano · ${planLabel({ start: last.start_date, end: last.end_date })}`
  return 'Ainda sem plano'
}

/** One card of the summary: a title, the main value, and a line under it. */
export interface SummaryCard {
  title: string
  value: string
  note: string
  /** A second value next to the main one: the target weight on the weight card (INU-88). */
  aside?: string
}

const ONE_DECIMAL = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const UP_TO_TWO = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 2 })
const WHOLE_OR_ONE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })

function year(date: string, today: string): boolean {
  return date.slice(0, 4) !== today.slice(0, 4)
}

function signed(change: number, format: Intl.NumberFormat, unit: string): string {
  const sign = change > 0 ? '+' : change < 0 ? '−' : ''
  return `${sign}${format.format(Math.abs(change))} ${unit}`
}

/** Her latest value of one kind, and the change since her own first one. */
function measureCard(measures: Measure[], kind: Measure['kind'], today: string): SummaryCard {
  const own = measures.filter((m) => m.kind === kind).sort((a, b) => a.measured_on.localeCompare(b.measured_on))
  const format = kind === 'weight' ? ONE_DECIMAL : WHOLE_OR_ONE
  const unit = kind === 'weight' ? 'kg' : 'cm'
  const name = kind === 'weight' ? 'Peso' : 'Perímetro da cintura'
  const last = own.at(-1)
  if (!last) return { title: name, value: '—', note: 'Ainda sem registos' }
  const first = own[0]
  const change = Math.round((last.value - first.value) * 10) / 10
  return {
    title: `${name} (${shortDate(last.measured_on, year(last.measured_on, today))})`,
    value: `${format.format(last.value)} ${unit}`,
    note:
      own.length < 2
        ? 'Primeiro registo'
        : `${signed(change, format, unit)} desde ${shortDate(first.measured_on, year(first.measured_on, today))}`,
  }
}

function doseCard(doses: Dose[], today: string): SummaryCard {
  const last = [...doses].sort((a, b) => b.taken_on.localeCompare(a.taken_on))[0]
  if (!last) return { title: 'Última dose registada', value: '—', note: 'Ainda sem doses registadas' }
  return {
    title: 'Última dose registada',
    value: `${UP_TO_TWO.format(last.dose_mg)} mg`,
    note: `${last.medication} · a ${shortDate(last.taken_on, year(last.taken_on, today))}`,
  }
}

/** Week number of a feedback, from 1, counted from the first consult (INU-54): week 1 starts the day after it. */
export function feedbackWeek(weekStart: string, firstConsult: string): number {
  return Math.floor((daysBetween(firstConsult, weekStart) - 1) / 7) + 1
}

/** "hoje", "há 2 dias", or "a 7 dez 2026" for an older date. */
function sentWhen(relative: string): string {
  return /^\d/.test(relative) ? `a ${relative}` : relative
}

/** The feedback only comes from the app: without it, the card says so instead of showing an empty value. */
function feedbackCard(patient: PatientDetail, feedback: SentFeedback[], today: string): SummaryCard {
  const last = [...feedback].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0]
  if (!last) {
    const noApp = patient.status === 'no_app' || patient.status === 'invited'
    return { title: 'Feedback semanal', value: '—', note: noApp ? 'Sem dados da app' : 'Ainda sem feedback' }
  }
  return {
    title: 'Feedback semanal',
    value: `Semana ${feedbackWeek(last.week_start, patient.first_consult_date)}`,
    note: `enviado ${sentWhen(relativeDay(last.submitted_at, today))}`,
  }
}

/** The summary cards: weight (with the target weight next to it, INU-88), waist, last dose (GLP-1 group, or when there are doses), last feedback. */
export function summaryCards(data: PatientPageData, today: string): SummaryCard[] {
  const weight = measureCard(data.measures, 'weight', today)
  if (data.target_weight_kg != null) weight.aside = `Objetivo ${ONE_DECIMAL.format(data.target_weight_kg)} kg`
  const cards = [weight, measureCard(data.measures, 'waist', today)]
  if (data.patient.on_glp1 || data.doses.length > 0) cards.push(doseCard(data.doses, today))
  cards.push(feedbackCard(data.patient, data.feedback, today))
  return cards
}

// ---------------------------------------------------------------------------
// Consult dates
// ---------------------------------------------------------------------------

export interface ConsultForm {
  first_consult_date: string
  next_consult_date: string
}

export interface ConsultDates {
  first_consult_date: string
  next_consult_date: string | null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Checks the consult dates: the first is required, the next is optional and not before the first. */
export function validateConsults(form: ConsultForm): { dates: ConsultDates } | { errors: Partial<Record<keyof ConsultForm, string>> } {
  const errors: Partial<Record<keyof ConsultForm, string>> = {}
  if (!DATE.test(form.first_consult_date)) errors.first_consult_date = 'Escreva a data da primeira consulta.'
  if (form.next_consult_date && !DATE.test(form.next_consult_date)) errors.next_consult_date = 'Data inválida.'
  else if (form.next_consult_date && !errors.first_consult_date && form.next_consult_date < form.first_consult_date)
    errors.next_consult_date = 'A próxima consulta não pode ser antes da primeira.'
  if (Object.keys(errors).length) return { errors }
  return { dates: { first_consult_date: form.first_consult_date, next_consult_date: form.next_consult_date || null } }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export type PatientTab = 'resumo' | 'ficha' | 'consultas' | 'calculos' | 'plano' | 'documentos'

export const TABS: { id: PatientTab; label: string }[] = [
  // The professional's order of work: clinical record, consults (INU-91), calculations, then the plan (INU-85).
  { id: 'resumo', label: 'Resumo e evolução' },
  { id: 'ficha', label: 'Ficha clínica (privada)' },
  { id: 'consultas', label: 'Consultas' },
  { id: 'calculos', label: 'Cálculos' },
  { id: 'plano', label: 'Plano' },
  { id: 'documentos', label: 'Documentos' },
]

/** The address of a patient's page and tab: `#/pacientes/<id>` for the summary, `#/pacientes/<id>/<tab>` for the others. */
export function patientHref(id: string, tab: PatientTab = 'resumo'): string {
  return tab === 'resumo' ? `#/pacientes/${id}` : `#/pacientes/${id}/${tab}`
}

/** Reads a patient page address; null when the address is not one. */
export function readPatientRoute(hash: string): { id: string; tab: PatientTab } | null {
  const match = /^#\/pacientes\/([0-9a-z-]+)(?:\/([a-z]+))?\/?$/i.exec(hash)
  if (!match) return null
  const tab = (match[2] ?? 'resumo') as PatientTab
  if (!TABS.some((t) => t.id === tab)) return null
  return { id: match[1], tab }
}
