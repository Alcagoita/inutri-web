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
