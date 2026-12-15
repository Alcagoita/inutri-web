import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type {
  AgendaPatient,
  Appointment,
  AppointmentDraft,
  ConsultType,
  ConsultTypeDraft,
  FreeSlot,
  Location,
  LocationDraft,
  Period,
  PeriodDraft,
  WaitlistEntry,
} from './model'
import { decisionError } from './model'
import type { Decision } from '../../../supabase/functions/_shared/appointments'

export interface AgendaSettings {
  types: ConsultType[]
  locations: Location[]
}

export interface AgendaData extends AgendaSettings {
  /** Every patient, in any app status (INU-93): she books for patients without the app too. */
  patients: AgendaPatient[]
  appointments: Appointment[]
  /** Requests from the app (INU-96) and the public page (INU-98) still waiting for her, whatever their day. */
  requests: Appointment[]
}

export interface WaitlistData extends AgendaSettings {
  patients: AgendaPatient[]
  /** Everyone still on the list (INU-97), in the order they joined. */
  entries: WaitlistEntry[]
}

/** What the agenda (INU-95) reads and writes. The access rules allow only the professional's own rows. */
export interface AgendaRepository {
  /** Settings, patients and the appointments that start in [from, to). */
  load(from: string, to: string): Promise<AgendaData>
  settings(): Promise<AgendaSettings>
  saveType(draft: ConsultTypeDraft, id?: string): Promise<void>
  /** Types and locations are archived, never deleted: past appointments keep pointing at them. */
  setTypeActive(id: string, active: boolean): Promise<void>
  saveLocation(draft: LocationDraft, id?: string): Promise<void>
  setLocationActive(id: string, active: boolean): Promise<void>
  /** Books a confirmed appointment by hand. */
  book(draft: AppointmentDraft): Promise<void>
  /** Changes the time, type or location; the patient stays. */
  move(id: string, draft: AppointmentDraft): Promise<void>
  cancel(id: string): Promise<void>
  /** The periods she opened for requests (INU-96). */
  periods(): Promise<Period[]>
  savePeriod(draft: PeriodDraft): Promise<void>
  /** Closes a period: appointments already made stay. */
  removePeriod(id: string): Promise<void>
  /**
   * Approves or declines a request (server function: the patient gets an email). Says whether the email left.
   * Approving a public request (INU-98) needs `patient`: NEW_PATIENT or the id of one of hers.
   */
  decide(id: string, decision: Decision, message: string | null, patient?: string): Promise<{ emailSent: boolean }>
  /** The waiting list (INU-97). */
  waitlist(): Promise<WaitlistData>
  /** Free times of a consult type in [from, to), at most 93 days. */
  freeSlots(consultTypeId: string, from: string, to: string): Promise<FreeSlot[]>
  /** Offers a free time to someone on the list. Says whether her email is on its way. */
  offerTime(entryId: string, startsAt: string): Promise<{ emailQueued: boolean }>
}

type DbError = { code?: string; message?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '23P01') throw new PatientsError('Já tem uma consulta a essa hora. Escolha outra hora.')
  if (error.code === 'PT409') throw new PatientsError('Essa hora já não está livre. Escolha outra hora.')
  if (error.code === 'PT404') throw new PatientsError('Esta paciente já não está na lista de espera.')
  if (error.code === '42501' || error.code === 'PGRST301') throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const price = (v: unknown) => (v === null || v === undefined ? null : Number(v))

const TYPE_COLUMNS = 'id, name, duration_minutes, price_eur, active'
const LOCATION_COLUMNS = 'id, kind, name, address, meeting_url, active'
const APPOINTMENT_COLUMNS =
  'id, patient_id, consult_type_id, location_id, starts_at, ends_at, price_eur, status, request:booking_requests(name, email, phone, note)'
const WAITLIST_COLUMNS = 'id, patient_id, consult_type_id, until_date, created_at, status, offered_at, offered_starts_at'
const PERIOD_COLUMNS =
  'id, location_id, on_date, weekday, valid_from, valid_until, starts_at, ends_at, availability_consult_types(consult_type_id)'
// The function runs in the EU, like the data (CLAUDE.md rule 12).
const REGION = FunctionRegion.EuWest1

type PeriodRow = Omit<Period, 'consult_type_ids'> & { availability_consult_types: { consult_type_id: string }[] | null }

// The client types an embedded row as a list; a request belongs to one appointment, so the server sends one object.
const toAppointments = (rows: unknown) => (rows as Appointment[]).map((a) => ({ ...a, price_eur: price(a.price_eur) }))

export function supabaseAgendaRepository(db: SupabaseClient): AgendaRepository {
  async function professionalId(doing: string): Promise<string> {
    const { data, error } = await db.auth.getUser()
    if (error || !data.user) fail(error ?? { code: '42501' }, doing)
    return data.user.id
  }

  async function settings(): Promise<AgendaSettings> {
    const doing = 'carregar os tipos de consulta e os locais'
    const [types, locations] = await Promise.all([
      db.from('consult_types').select(TYPE_COLUMNS).order('name'),
      db.from('locations').select(LOCATION_COLUMNS).order('name'),
    ])
    return {
      types: (check(types, doing) as ConsultType[]).map((t) => ({ ...t, price_eur: price(t.price_eur) })),
      locations: check(locations, doing) as Location[],
    }
  }

  return {
    settings,

    async load(from, to) {
      const doing = 'carregar a agenda'
      const [base, patients, appointments, requests] = await Promise.all([
        settings(),
        db.from('patients').select('id, name, status, email').order('name'),
        db
          .from('appointments')
          .select(APPOINTMENT_COLUMNS)
          .gte('starts_at', from)
          .lt('starts_at', to)
          .order('starts_at'),
        db
          .from('appointments')
          .select(APPOINTMENT_COLUMNS)
          .eq('status', 'requested')
          .gt('ends_at', new Date().toISOString())
          .order('starts_at'),
      ])
      return {
        ...base,
        patients: check(patients, doing) as AgendaPatient[],
        appointments: toAppointments(check(appointments, doing)),
        requests: toAppointments(check(requests, doing)),
      }
    },

    async saveType(draft, id) {
      const doing = 'guardar o tipo de consulta'
      if (id) check(await db.from('consult_types').update(draft).eq('id', id), doing)
      else check(await db.from('consult_types').insert({ ...draft, professional_id: await professionalId(doing) }), doing)
    },

    async setTypeActive(id, active) {
      check(await db.from('consult_types').update({ active }).eq('id', id), 'atualizar o tipo de consulta')
    },

    async saveLocation(draft, id) {
      const doing = 'guardar o local'
      if (id) check(await db.from('locations').update(draft).eq('id', id), doing)
      else check(await db.from('locations').insert({ ...draft, professional_id: await professionalId(doing) }), doing)
    },

    async setLocationActive(id, active) {
      check(await db.from('locations').update({ active }).eq('id', id), 'atualizar o local')
    },

    async book(draft) {
      const doing = 'marcar a consulta'
      check(
        await db.from('appointments').insert({
          ...draft,
          professional_id: await professionalId(doing),
          status: 'confirmed',
          origin: 'professional',
        }),
        doing,
      )
    },

    async move(id, draft) {
      // The patient of an appointment never changes (database rule); only the time, type, location and price.
      const { consult_type_id, location_id, starts_at, ends_at, price_eur } = draft
      check(
        await db.from('appointments').update({ consult_type_id, location_id, starts_at, ends_at, price_eur }).eq('id', id),
        'mudar a consulta',
      )
    },

    async cancel(id) {
      check(await db.from('appointments').update({ status: 'cancelled' }).eq('id', id), 'desmarcar a consulta')
    },

    async periods() {
      const rows = check(await db.from('availability').select(PERIOD_COLUMNS).order('starts_at'), 'carregar os horários') as PeriodRow[]
      // The database keeps times as HH:MM:SS; the website works in HH:MM.
      return rows.map(({ availability_consult_types: types, ...p }) => ({
        ...p,
        starts_at: p.starts_at.slice(0, 5),
        ends_at: p.ends_at.slice(0, 5),
        consult_type_ids: (types ?? []).map((t) => t.consult_type_id),
      }))
    },

    async savePeriod(draft) {
      const doing = 'abrir o horário'
      const { consult_type_ids, ...period } = draft
      const id = crypto.randomUUID()
      check(await db.from('availability').insert({ ...period, id, professional_id: await professionalId(doing) }), doing)
      const types = await db
        .from('availability_consult_types')
        .insert(consult_type_ids.map((consult_type_id) => ({ availability_id: id, consult_type_id })))
      if (types.error) {
        // A period without its types accepts nothing: take it away again.
        await db.from('availability').delete().eq('id', id)
        fail(types.error, doing)
      }
    },

    async removePeriod(id) {
      check(await db.from('availability').delete().eq('id', id), 'fechar o horário')
    },

    async decide(id, decision, message, patient) {
      const { data, error } = await db.functions.invoke('decide-appointment', {
        body: { appointmentId: id, decision, message, ...(patient ? { patient } : {}) },
        region: REGION,
      })
      if (!error) return { emailSent: !!(data as { emailSent?: boolean } | null)?.emailSent }
      let code: string | undefined
      if (error instanceof FunctionsHttpError)
        code = await (error.context as Response)
          .json()
          .then((b: { code?: string }) => b.code)
          .catch(() => undefined)
      console.error('decide appointment', code ?? error)
      throw new PatientsError(decisionError(code))
    },

    async waitlist() {
      const doing = 'carregar a lista de espera'
      const [base, patients, entries] = await Promise.all([
        settings(),
        db.from('patients').select('id, name, status').order('name'),
        db.from('waitlist').select(WAITLIST_COLUMNS).in('status', ['waiting', 'offered']).order('created_at'),
      ])
      return {
        ...base,
        patients: check(patients, doing) as AgendaPatient[],
        entries: check(entries, doing) as WaitlistEntry[],
      }
    },

    async freeSlots(consultTypeId, from, to) {
      const doing = 'ver as horas livres'
      const answer = await db.rpc('free_slots', {
        p_professional_id: await professionalId(doing),
        p_consult_type_id: consultTypeId,
        p_from: from,
        p_to: to,
      })
      return check(answer, doing) as FreeSlot[]
    },

    async offerTime(entryId, startsAt) {
      const queued = check(
        await db.rpc('offer_waitlist_time', { p_waitlist_id: entryId, p_starts_at: startsAt }),
        'oferecer a vaga',
      )
      return { emailQueued: queued === true }
    },
  }
}
