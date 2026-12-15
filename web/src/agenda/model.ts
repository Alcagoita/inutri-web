// The agenda (INU-95, decided in INU-93): consult types, locations and appointments booked by hand.
// Times are stored as timestamptz and shown in Lisbon time. Prices are informative only.

import { TABS, type PatientTab } from '../patients/summary'
import type { AppStatus } from '../patients/model'

export type LocationKind = 'in_person' | 'online'
export type AppointmentStatus = 'requested' | 'confirmed' | 'declined' | 'cancelled'

export interface ConsultType {
  id: string
  name: string
  duration_minutes: number
  price_eur: number | null
  active: boolean
}

export interface Location {
  id: string
  kind: LocationKind
  name: string
  address: string | null
  meeting_url: string | null
  active: boolean
}

export interface AgendaPatient {
  id: string
  name: string
  status: AppStatus
  /** To find the person of a public request among her patients (INU-98). */
  email?: string | null
}

/** Who asked on the public page (INU-98), for a request that has no patient until she approves it. */
export interface PublicRequest {
  name: string
  email: string
  phone: string
  note: string | null
}

export interface Appointment {
  id: string
  patient_id: string | null
  consult_type_id: string
  location_id: string
  starts_at: string
  ends_at: string
  price_eur: number | null
  status: AppointmentStatus
  /** Set only on appointments that came from the public page. */
  request?: PublicRequest | null
}

export type AgendaView = 'dia' | 'semana'

// ---------------------------------------------------------------------------
// Lisbon dates and times
// ---------------------------------------------------------------------------

const TZ = 'Europe/Lisbon'
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** The Lisbon date (YYYY-MM-DD) and time (HH:MM) of an instant. */
export function lisbonParts(at: string | Date): { date: string; time: string } {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(at)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

/** The instant (ISO, UTC) of a Lisbon date and time, summer time included. */
export function lisbonInstant(date: string, time: string): string {
  const guess = Date.parse(`${date}T${time}:00Z`)
  // Lisbon is UTC or UTC+1: read what the guess shows in Lisbon and move by the difference.
  let at = guess
  for (let i = 0; i < 2; i++) {
    const shown = lisbonParts(new Date(at))
    const diff = Date.parse(`${shown.date}T${shown.time}:00Z`) - guess
    at -= diff
    if (diff === 0) break
  }
  return new Date(at).toISOString()
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Monday of the week of a date. */
export function weekStart(date: string): string {
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7
  return addDays(date, -weekday)
}

/** The days shown: one day, or Monday to Sunday. */
export function viewDays(view: AgendaView, date: string): string[] {
  if (view === 'dia') return [date]
  const monday = weekStart(date)
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

/** The instants read from the database for a view: from the first day's midnight to the next day after the last. */
export function viewRange(view: AgendaView, date: string): { from: string; to: string } {
  const days = viewDays(view, date)
  return { from: lisbonInstant(days[0], '00:00'), to: lisbonInstant(addDays(days[days.length - 1], 1), '00:00') }
}

/** The date reached by the arrows: one day or one week. */
export function stepDate(view: AgendaView, date: string, direction: 1 | -1): string {
  return addDays(date, direction * (view === 'dia' ? 1 : 7))
}

const DAY_LABEL = new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "segunda-feira, 14 de dezembro" */
export function dayLabel(date: string): string {
  return DAY_LABEL.format(new Date(`${date}T12:00:00Z`))
}

/** The title of the view: the day, or "14 – 20 de dezembro" for the week ("28 de dezembro – 3 de janeiro" across months). */
export function viewTitle(view: AgendaView, date: string): string {
  if (view === 'dia') return dayLabel(date)
  const days = viewDays(view, date)
  const [, m1, d1] = days[0].split('-').map(Number)
  const [, m2, d2] = days[6].split('-').map(Number)
  return m1 === m2 ? `${d1} – ${d2} de ${MONTHS[m2 - 1]}` : `${d1} de ${MONTHS[m1 - 1]} – ${d2} de ${MONTHS[m2 - 1]}`
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** "45 min", "1 h", "1 h 30 min" */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

const EUR = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' })

/** The price, informative only; "Sem preço" when there is none. */
export function priceLabel(price: number | null): string {
  return price === null ? 'Sem preço' : EUR.format(price)
}

export function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000)
}

/** Where the consult happens: the in-person name and address, or "Online". */
export function locationLabel(location: Location | undefined): string {
  if (!location) return '—'
  return location.kind === 'online' ? 'Online' : `${location.name} · ${location.address ?? ''}`.replace(/ · $/, '')
}

/**
 * The page where she writes the notes and goals of the consult: the patient's "Consultas" tab (INU-91).
 * Until that tab exists, the patient's page.
 */
export function consultsHref(patientId: string): string {
  const tab = TABS.find((t) => (t.id as string) === 'consultas')?.id as PatientTab | undefined
  return tab ? `#/pacientes/${patientId}/${tab}` : `#/pacientes/${patientId}`
}

// ---------------------------------------------------------------------------
// Appointments: what the day shows and the overlap rule
// ---------------------------------------------------------------------------

/** Appointments that hold time in the agenda: requested and confirmed (the database's overlap rule). */
export function holdsTime(a: Pick<Appointment, 'status'>): boolean {
  return a.status === 'requested' || a.status === 'confirmed'
}

/** The appointments of a Lisbon day that hold time, earliest first. */
export function appointmentsOn(appointments: Appointment[], date: string): Appointment[] {
  return appointments
    .filter((a) => holdsTime(a) && lisbonParts(a.starts_at).date === date)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/** The first appointment that shares time with [starts, ends), leaving out the one being changed. */
export function findOverlap(
  appointments: Appointment[],
  starts: string,
  ends: string,
  ignoreId: string | null = null,
): Appointment | null {
  const s = Date.parse(starts)
  const e = Date.parse(ends)
  return (
    appointments.find(
      (a) => a.id !== ignoreId && holdsTime(a) && Date.parse(a.starts_at) < e && s < Date.parse(a.ends_at),
    ) ?? null
  )
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

type Errors<F> = Partial<Record<keyof F, string>>

/** A decimal written with a comma or a point; null when empty, NaN when not a number. */
function readNumber(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!t) return null
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
}

export interface ConsultTypeForm {
  name: string
  duration: string
  price: string
}

export type ConsultTypeDraft = Pick<ConsultType, 'name' | 'duration_minutes' | 'price_eur'>

export function consultTypeForm(type?: ConsultType): ConsultTypeForm {
  return type
    ? { name: type.name, duration: String(type.duration_minutes), price: type.price_eur === null ? '' : String(type.price_eur).replace('.', ',') }
    : { name: '', duration: '60', price: '' }
}

export function validateConsultType(form: ConsultTypeForm): { draft: ConsultTypeDraft } | { errors: Errors<ConsultTypeForm> } {
  const errors: Errors<ConsultTypeForm> = {}
  const name = form.name.trim()
  if (!name) errors.name = 'Escreva o nome do tipo de consulta.'
  const duration = readNumber(form.duration)
  if (duration === null || !Number.isInteger(duration) || duration <= 0 || duration > 600)
    errors.duration = 'Escreva a duração em minutos (por exemplo, 60).'
  const price = readNumber(form.price)
  if (Number.isNaN(price) || (price !== null && Math.round(price * 100) !== price * 100))
    errors.price = 'Escreva o preço em euros (por exemplo, 45 ou 45,50), ou deixe vazio.'
  if (Object.keys(errors).length) return { errors }
  return { draft: { name, duration_minutes: duration as number, price_eur: price } }
}

export interface LocationForm {
  kind: LocationKind
  name: string
  address: string
  meeting_url: string
}

export type LocationDraft = Pick<Location, 'kind' | 'name' | 'address' | 'meeting_url'>

export function locationForm(location?: Location): LocationForm {
  return location
    ? { kind: location.kind, name: location.name, address: location.address ?? '', meeting_url: location.meeting_url ?? '' }
    : { kind: 'in_person', name: '', address: '', meeting_url: '' }
}

const MEETING_URL = /^https:\/\/\S+$/

export function validateLocation(form: LocationForm): { draft: LocationDraft } | { errors: Errors<LocationForm> } {
  const errors: Errors<LocationForm> = {}
  const name = form.name.trim()
  if (!name) errors.name = form.kind === 'online' ? 'Escreva um nome (por exemplo, "Videochamada").' : 'Escreva o nome do consultório.'
  const address = form.address.trim()
  const url = form.meeting_url.trim()
  if (form.kind === 'in_person' && !address) errors.address = 'Escreva a morada.'
  if (form.kind === 'online' && !MEETING_URL.test(url))
    errors.meeting_url = 'Cole o link da sua sala de videochamada, a começar por https://.'
  if (Object.keys(errors).length) return { errors }
  return {
    draft:
      form.kind === 'online'
        ? { kind: 'online', name, address: null, meeting_url: url }
        : { kind: 'in_person', name, address, meeting_url: null },
  }
}

export interface AppointmentForm {
  patient_id: string
  consult_type_id: string
  location_id: string
  date: string
  time: string
}

export interface AppointmentDraft {
  patient_id: string
  consult_type_id: string
  location_id: string
  starts_at: string
  ends_at: string
  price_eur: number | null
}

export function appointmentForm(date: string, types: ConsultType[], locations: Location[], appointment?: Appointment): AppointmentForm {
  if (appointment) {
    const { date: d, time } = lisbonParts(appointment.starts_at)
    return {
      patient_id: appointment.patient_id ?? '',
      consult_type_id: appointment.consult_type_id,
      location_id: appointment.location_id,
      date: d,
      time,
    }
  }
  return {
    patient_id: '',
    consult_type_id: types.find((t) => t.active)?.id ?? '',
    location_id: locations.find((l) => l.active)?.id ?? '',
    date,
    time: '09:00',
  }
}

/**
 * Checks a booking by hand: patient, active type and location, a valid Lisbon date and time, and no overlap
 * with another appointment that holds time. The end comes from the type's duration; the price is copied from it.
 */
export function validateAppointment(
  form: AppointmentForm,
  context: { types: ConsultType[]; locations: Location[]; appointments: Appointment[]; editing?: Appointment },
): { draft: AppointmentDraft } | { errors: Errors<AppointmentForm> } {
  const errors: Errors<AppointmentForm> = {}
  const { editing } = context
  if (!form.patient_id) errors.patient_id = 'Escolha a paciente.'
  const type = context.types.find((t) => t.id === form.consult_type_id)
  // A type or location archived after the booking stays valid for that booking.
  if (!type || (!type.active && type.id !== editing?.consult_type_id)) errors.consult_type_id = 'Escolha o tipo de consulta.'
  const location = context.locations.find((l) => l.id === form.location_id)
  if (!location || (!location.active && location.id !== editing?.location_id)) errors.location_id = 'Escolha o local.'
  if (!DATE.test(form.date) || Number.isNaN(Date.parse(`${form.date}T00:00:00Z`))) errors.date = 'Escreva a data.'
  if (!TIME.test(form.time)) errors.time = 'Escreva a hora (por exemplo, 09:30).'
  if (Object.keys(errors).length || !type) return { errors }

  const starts_at = lisbonInstant(form.date, form.time)
  const ends_at = new Date(Date.parse(starts_at) + type.duration_minutes * 60_000).toISOString()
  const clash = findOverlap(context.appointments, starts_at, ends_at, editing?.id ?? null)
  if (clash) {
    const s = lisbonParts(clash.starts_at).time
    const e = lisbonParts(clash.ends_at).time
    return { errors: { time: `Já tem uma consulta das ${s} às ${e}. Escolha outra hora.` } }
  }
  // A change keeps the price of the booking unless the type changes.
  const price_eur = editing && editing.consult_type_id === type.id ? editing.price_eur : type.price_eur
  return { draft: { patient_id: form.patient_id, consult_type_id: type.id, location_id: form.location_id, starts_at, ends_at, price_eur } }
}

// ---------------------------------------------------------------------------
// Open periods (INU-96): one day or every week, hours, location and the consult types it accepts
// ---------------------------------------------------------------------------

export interface Period {
  id: string
  location_id: string
  /** One day, or null for a weekly period. */
  on_date: string | null
  /** 0 = Monday … 6 = Sunday, or null for one day. */
  weekday: number | null
  valid_from: string | null
  valid_until: string | null
  /** HH:MM, Lisbon time. */
  starts_at: string
  ends_at: string
  consult_type_ids: string[]
}

export type PeriodDraft = Omit<Period, 'id'>

const WEEKLY = [
  'Todas as segundas-feiras',
  'Todas as terças-feiras',
  'Todas as quartas-feiras',
  'Todas as quintas-feiras',
  'Todas as sextas-feiras',
  'Todos os sábados',
  'Todos os domingos',
]

export const WEEKDAYS = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo']

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7
}

/** "14 de dezembro de 2026" */
export function longDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${d} de ${MONTHS[m - 1]} de ${y}`
}

/** "Todas as segundas-feiras, a partir de 14 de dezembro de 2026" or "segunda-feira, 14 de dezembro". */
export function periodDays(period: Period): string {
  if (period.on_date) return dayLabel(period.on_date)
  const every = WEEKLY[period.weekday ?? 0]
  const from = period.valid_from ? longDate(period.valid_from) : ''
  return period.valid_until
    ? `${every}, de ${from} a ${longDate(period.valid_until)}`
    : `${every}, a partir de ${from}`
}

/** A period that no longer opens any day from today on. */
export function periodIsOver(period: Period, today: string): boolean {
  if (period.on_date) return period.on_date < today
  return !!period.valid_until && period.valid_until < today
}

/** Running periods first (one-day ones by date, weekly ones by weekday), then those that are over. */
export function sortPeriods(periods: Period[], today: string): Period[] {
  const key = (p: Period) =>
    `${periodIsOver(p, today) ? 1 : 0}|${p.on_date ? `1|${p.on_date}` : `0|${p.weekday}`}|${p.starts_at}`
  return [...periods].sort((a, b) => key(a).localeCompare(key(b)))
}

export interface PeriodForm {
  repeat: 'once' | 'weekly'
  date: string
  weekday: string
  valid_from: string
  valid_until: string
  starts: string
  ends: string
  location_id: string
  consult_type_ids: string[]
}

export function periodForm(today: string, types: ConsultType[], locations: Location[]): PeriodForm {
  return {
    repeat: 'weekly',
    date: today,
    weekday: String(weekdayOf(today)),
    valid_from: today,
    valid_until: '',
    starts: '09:00',
    ends: '13:00',
    location_id: locations.find((l) => l.active)?.id ?? '',
    consult_type_ids: types.filter((t) => t.active).map((t) => t.id),
  }
}

const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/**
 * Checks a period: an active location, at least one active type that fits in the hours, start before end,
 * and a day from today on (one day) or a weekday with its first day and optional last day (every week).
 */
export function validatePeriod(
  form: PeriodForm,
  context: { types: ConsultType[]; locations: Location[]; today: string },
): { draft: PeriodDraft } | { errors: Errors<PeriodForm> } {
  const errors: Errors<PeriodForm> = {}
  const location = context.locations.find((l) => l.id === form.location_id && l.active)
  if (!location) errors.location_id = 'Escolha o local.'
  const chosen = context.types.filter((t) => t.active && form.consult_type_ids.includes(t.id))
  if (!chosen.length) errors.consult_type_ids = 'Escolha pelo menos um tipo de consulta.'

  if (!TIME.test(form.starts)) errors.starts = 'Escreva a hora de início (por exemplo, 09:00).'
  if (!TIME.test(form.ends)) errors.ends = 'Escreva a hora de fim (por exemplo, 13:00).'
  else if (TIME.test(form.starts)) {
    const length = minutesOf(form.ends) - minutesOf(form.starts)
    const longest = chosen.find((t) => t.duration_minutes > length)
    if (length <= 0) errors.ends = 'A hora de fim tem de ser depois da hora de início.'
    else if (longest)
      errors.ends = `«${longest.name}» dura ${durationLabel(longest.duration_minutes)}: não cabe neste horário.`
  }

  if (form.repeat === 'once') {
    if (!isDate(form.date)) errors.date = 'Escreva o dia.'
    else if (form.date < context.today) errors.date = 'Escolha um dia de hoje em diante.'
  } else {
    if (!/^[0-6]$/.test(form.weekday)) errors.weekday = 'Escolha o dia da semana.'
    if (!isDate(form.valid_from)) errors.valid_from = 'Escreva a partir de que dia.'
    if (form.valid_until && !isDate(form.valid_until)) errors.valid_until = 'Escreva o último dia, ou deixe vazio.'
    else if (form.valid_until && isDate(form.valid_from) && form.valid_until < form.valid_from)
      errors.valid_until = 'O último dia tem de ser depois do primeiro.'
    else if (form.valid_until && form.valid_until < context.today) errors.valid_until = 'O último dia já passou.'
  }
  if (Object.keys(errors).length) return { errors }

  const days =
    form.repeat === 'once'
      ? { on_date: form.date, weekday: null, valid_from: null, valid_until: null }
      : { on_date: null, weekday: Number(form.weekday), valid_from: form.valid_from, valid_until: form.valid_until || null }
  return {
    draft: {
      ...days,
      location_id: form.location_id,
      starts_at: form.starts,
      ends_at: form.ends,
      consult_type_ids: chosen.map((t) => t.id),
    },
  }
}

// ---------------------------------------------------------------------------
// Requests from the app (INU-96) and from the public page (INU-98): waiting for her approval
// ---------------------------------------------------------------------------

/** Requests still waiting, that have not ended yet, earliest first. */
export function pendingRequests(appointments: Appointment[], now: Date = new Date()): Appointment[] {
  return appointments
    .filter((a) => a.status === 'requested' && (a.patient_id || a.request) && Date.parse(a.ends_at) > now.getTime())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/** What she reads after deciding, with whether the email left. */
export function decisionNotice(decision: 'confirmed' | 'declined', emailSent: boolean): string {
  const done = decision === 'confirmed' ? 'Consulta confirmada.' : 'Pedido recusado.'
  return emailSent
    ? `${done} A paciente é avisada na app e por email.`
    : `${done} A paciente é avisada na app; o email não seguiu.`
}

/** A request from the public page, still without a patient: approving it needs one (INU-98). */
export function needsPatient(a: Appointment): boolean {
  return a.status === 'requested' && !a.patient_id && !!a.request
}

/** The patient with the same email as the request, to suggest linking her; null when there is none. */
export function samePatient(request: PublicRequest, patients: AgendaPatient[]): AgendaPatient | null {
  const email = request.email.trim().toLowerCase()
  return patients.find((p) => p.email?.trim().toLowerCase() === email) ?? null
}

/** What she reads after deciding a public request: the answer goes only by email, and what is left for her to do. */
export function publicDecisionNotice(
  decision: 'confirmed' | 'declined',
  emailSent: boolean,
  { created, online }: { created: boolean; online: boolean },
): string {
  return [
    decision === 'confirmed' ? 'Consulta confirmada.' : 'Pedido recusado.',
    emailSent ? 'A resposta seguiu por email.' : 'O email não seguiu: avise a pessoa por telefone.',
    ...(created ? ['A ficha foi criada: confirme nela o grupo (com ou sem GLP-1).'] : []),
    ...(decision === 'confirmed' && online ? ['Envie-lhe o link da videochamada.'] : []),
  ].join(' ')
}

/** The message after a failed decision, from the server function's code. */
export function decisionError(code: string | undefined): string {
  if (code === 'not_requested') return 'Este pedido já não está à espera: a paciente cancelou-o ou já foi decidido.'
  if (code === 'email_taken') return 'Já existe uma ficha com este email. Associe o pedido a essa paciente.'
  if (code === 'needs_patient') return 'Escolha a ficha da paciente antes de aprovar.'
  if (code === 'not_allowed' || code === 'not_signed_in') return 'A sessão terminou ou não tem acesso. Entre de novo.'
  return 'Não foi possível guardar a decisão. Tente outra vez.'
}

// ---------------------------------------------------------------------------
// Waiting list (INU-97): shown in the order they joined, which gives no priority; the database offers the times that open, she offers by hand
// ---------------------------------------------------------------------------

export interface WaitlistEntry {
  id: string
  patient_id: string
  consult_type_id: string
  /** She wants a consult before this date. */
  until_date: string
  created_at: string
  status: 'waiting' | 'offered'
  offered_at: string | null
  offered_starts_at: string | null
}

export interface FreeSlot {
  starts_at: string
  ends_at: string
  location_id: string
}

export interface OfferTime {
  starts_at: string
  /** The places where the time is free. */
  location_ids: string[]
}

/** The order of the list: who joined first. */
export function sortWaitlist(entries: WaitlistEntry[]): WaitlistEntry[] {
  return [...entries].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id))
}

/** The time offered to her and still to come, or null (an offer whose time passed is waiting again). */
export function liveOffer(entry: WaitlistEntry, now: Date = new Date()): string | null {
  if (entry.status !== 'offered' || !entry.offered_starts_at) return null
  return Date.parse(entry.offered_starts_at) > now.getTime() ? entry.offered_starts_at : null
}

/** Her date has come: no time fits any more until she joins again with a new date. */
export function dateIsOver(entry: WaitlistEntry, today: string): boolean {
  return entry.until_date <= today
}

/** Where to look for free times for her: from now to the start of her date, at most 92 days (the database's limit). */
export function offerRange(entry: WaitlistEntry, now: Date = new Date()): { from: string; to: string } {
  const limit = new Date(now.getTime() + 92 * 24 * 60 * 60_000).toISOString()
  const until = lisbonInstant(entry.until_date, '00:00')
  return { from: now.toISOString(), to: until < limit ? until : limit }
}

/** Free times as choices, earliest first: a time free in two places is one choice (the offer carries only the time). */
export function offerTimes(slots: FreeSlot[]): OfferTime[] {
  const times = new Map<string, OfferTime>()
  for (const s of slots) {
    const key = new Date(s.starts_at).toISOString()
    const time = times.get(key) ?? { starts_at: key, location_ids: [] }
    if (!time.location_ids.includes(s.location_id)) time.location_ids.push(s.location_id)
    times.set(key, time)
  }
  return [...times.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/** "sexta-feira, 18 de dezembro, às 10:00" */
export function timeLabel(startsAt: string): string {
  const { date, time } = lisbonParts(startsAt)
  return `${dayLabel(date)}, às ${time}`
}
