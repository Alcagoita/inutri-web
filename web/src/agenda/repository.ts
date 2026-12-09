import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type {
  AgendaPatient,
  Appointment,
  AppointmentDraft,
  ConsultType,
  ConsultTypeDraft,
  Location,
  LocationDraft,
} from './model'

export interface AgendaSettings {
  types: ConsultType[]
  locations: Location[]
}

export interface AgendaData extends AgendaSettings {
  /** Every patient, in any app status (INU-93): she books for patients without the app too. */
  patients: AgendaPatient[]
  appointments: Appointment[]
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
}

type DbError = { code?: string; message?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '23P01') throw new PatientsError('Já tem uma consulta a essa hora. Escolha outra hora.')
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
const APPOINTMENT_COLUMNS = 'id, patient_id, consult_type_id, location_id, starts_at, ends_at, price_eur, status'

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
      const [base, patients, appointments] = await Promise.all([
        settings(),
        db.from('patients').select('id, name, status').order('name'),
        db
          .from('appointments')
          .select(APPOINTMENT_COLUMNS)
          .gte('starts_at', from)
          .lt('starts_at', to)
          .order('starts_at'),
      ])
      return {
        ...base,
        patients: check(patients, doing) as AgendaPatient[],
        appointments: (check(appointments, doing) as Appointment[]).map((a) => ({ ...a, price_eur: price(a.price_eur) })),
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
  }
}
