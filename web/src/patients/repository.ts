import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import type { InviteRefusal } from '../../../supabase/functions/invite-patient/rules'
import {
  reactivatedStatus,
  type FeedbackMark,
  type NewPatientDraft,
  type Patient,
  type PatientDraft,
  type PlanSpan,
  type Weight,
} from './model'

export interface PatientsData {
  patients: Patient[]
  plans: PlanSpan[]
  weights: Weight[]
  feedback: FeedbackMark[]
  /** Patients with a consent of any method (INU-59). */
  consented?: string[]
}

/** Everything the patients page reads and writes. */
export interface PatientsRepository {
  load(): Promise<PatientsData>
  /** Creates the patient without the app (status `no_app`) and returns her id. It sends nothing (INU-51). */
  create(draft: NewPatientDraft): Promise<string>
  update(id: string, draft: PatientDraft): Promise<void>
  /** Saves her email, asked when inviting a patient who had none. */
  setEmail(id: string, email: string): Promise<void>
  /** Creates her account and sends the invite email (a new 6-digit code each time); she becomes invited. */
  invite(id: string): Promise<void>
  setAccess(patient: Patient, active: boolean): Promise<void>
}

/** A message for the professional; the technical detail stays in the console. */
export class PatientsError extends Error {}

const INVITE_MESSAGE: Record<InviteRefusal, string> = {
  not_signed_in: 'A sessão terminou. Entre de novo.',
  bad_request: 'Não foi possível enviar o convite. Tente outra vez.',
  not_found: 'Não encontrámos esta paciente entre as suas.',
  already_active: 'Esta paciente já escolheu a palavra-passe: não precisa de convite.',
  deactivated: 'O acesso desta paciente está desativado. Reative-o antes de enviar o convite.',
  no_email: 'Esta paciente ainda não tem email. Acrescente-o antes de enviar o convite.',
  email_has_account: 'Este email já tem uma conta. Confirme o email da paciente.',
  too_many_emails: 'Enviámos emails a mais há pouco. Espere uns minutos e tente outra vez.',
  send_failed: 'O email do convite não seguiu. Tente outra vez daqui a pouco.',
}

export function inviteMessage(code: string | undefined): string {
  return INVITE_MESSAGE[code as InviteRefusal] ?? INVITE_MESSAGE.send_failed
}

function fail(error: { code?: string; message: string }, doing: string): never {
  console.error(doing, error)
  if (error.code === '23505') throw new PatientsError('Já existe uma paciente com este email.')
  if (error.code === '42501' || error.code === 'PGRST301')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

const PAGE = 1000 // Supabase returns at most 1000 rows per request.

type Query<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code?: string; message: string } | null }>

async function all<T>(query: Query<T>, doing: string): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) fail(error, doing)
    rows.push(...(data ?? []))
    if ((data ?? []).length < PAGE) return rows
  }
}

export function supabasePatientsRepository(db: SupabaseClient): PatientsRepository {
  return {
    async load() {
      const doing = 'carregar as pacientes'
      // The access rules return only her own patients (and only with the login's second step).
      const [patients, plans, weights, feedback, consents] = await Promise.all([
        all<Patient>(
          (a, b) =>
            db
              .from('patients')
              .select('id, name, email, on_glp1, status, invited_at, activated_at, next_consult_date, activity_level')
              .order('id')
              .range(a, b),
          doing,
        ),
        all<PlanSpan>((a, b) => db.from('plans').select('patient_id, start_date, end_date').order('id').range(a, b), doing),
        all<{ patient_id: string; measured_on: string; value: number | string }>(
          (a, b) =>
            db
              .from('measurements')
              .select('patient_id, measured_on, value')
              .eq('kind', 'weight')
              .eq('status', 'confirmed')
              .order('id')
              .range(a, b),
          doing,
        ),
        all<FeedbackMark>(
          (a, b) =>
            db
              .from('feedback')
              .select('patient_id, submitted_at, read_at')
              .not('submitted_at', 'is', null)
              .order('id')
              .range(a, b),
          doing,
        ),
        all<{ patient_id: string }>((a, b) => db.from('consents').select('patient_id').order('id').range(a, b), doing),
      ])
      // Supabase may send numeric columns as text.
      return {
        patients,
        plans,
        weights: weights.map((w) => ({ ...w, value: Number(w.value) })),
        feedback,
        consented: [...new Set(consents.map((c) => c.patient_id))],
      }
    },

    async create(draft) {
      const { data: session } = await db.auth.getSession()
      const professionalId = session.session?.user.id
      if (!professionalId) throw new PatientsError('A sessão terminou. Entre de novo.')
      const { data, error } = await db
        .from('patients')
        .insert({ ...draft, professional_id: professionalId })
        .select('id')
        .single()
      if (error) fail(error, 'criar a paciente')
      return (data as { id: string }).id
    },

    async update(id, draft) {
      const { error } = await db.from('patients').update(draft).eq('id', id)
      if (error) fail(error, 'guardar a paciente')
    },

    async setEmail(id, email) {
      const { error } = await db.from('patients').update({ email }).eq('id', id)
      if (error) fail(error, 'guardar o email')
    },

    async invite(id) {
      const { error } = await db.functions.invoke('invite-patient', {
        body: { patientId: id },
        // The function runs in the EU, like the data (CLAUDE.md rule 12).
        region: FunctionRegion.EuWest1,
      })
      if (!error) return
      let code: string | undefined
      if (error instanceof FunctionsHttpError) {
        code = await (error.context as Response)
          .json()
          .then((b: { code?: string }) => b.code)
          .catch(() => undefined)
      }
      console.error('invite', code ?? error)
      throw new PatientsError(inviteMessage(code))
    },

    async setAccess(patient, active) {
      const change = active
        ? { status: reactivatedStatus(patient), deactivated_at: null }
        : { status: 'deactivated', deactivated_at: new Date().toISOString() }
      const { error } = await db.from('patients').update(change).eq('id', patient.id)
      if (error) fail(error, active ? 'reativar o acesso' : 'desativar o acesso')
    },
  }
}
