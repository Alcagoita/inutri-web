import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from './repository'
import type { ActivityLevel } from './model'
import type { ConsultDates, Dose, Measure, PatientDetail, PatientPageData, SentFeedback } from './summary'

/** What a patient's page (INU-8) reads and writes. */
export interface PatientRepository {
  /** Her page's data; null when she is not one of the professional's patients. */
  load(id: string): Promise<PatientPageData | null>
  saveConsults(id: string, dates: ConsultDates): Promise<void>
  /** Her physical activity level, or null for "Por definir" (INU-68). */
  saveActivityLevel(id: string, level: ActivityLevel | null): Promise<void>
}

type DbError = { code?: string; message: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error)
  if (error.code === '42501' || error.code === 'PGRST301')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function rows<T>(answer: { data: T[] | null; error: DbError | null }, doing: string): T[] {
  if (answer.error) fail(answer.error, doing)
  return answer.data ?? []
}

export function supabasePatientRepository(db: SupabaseClient): PatientRepository {
  return {
    async load(id) {
      const doing = 'carregar a paciente'
      // The access rules return only her own patients, with the login's second step, whatever their app status.
      const [patient, plans, measures, doses, feedback, record] = await Promise.all([
        db
          .from('patients')
          .select('id, name, email, on_glp1, status, invited_at, activated_at, first_consult_date, next_consult_date, activity_level')
          .eq('id', id)
          .maybeSingle(),
        db.from('plans').select('start_date, end_date').eq('patient_id', id),
        // Only confirmed values: a patient's own entry counts once the professional confirms it.
        db
          .from('measurements')
          .select('measured_on, kind, value')
          .eq('patient_id', id)
          .in('kind', ['weight', 'waist'])
          .eq('status', 'confirmed'),
        db.from('doses').select('taken_on, medication, dose_mg').eq('patient_id', id).order('taken_on', { ascending: false }).limit(1),
        db
          .from('feedback')
          .select('week_start, submitted_at')
          .eq('patient_id', id)
          .not('submitted_at', 'is', null)
          .order('submitted_at', { ascending: false })
          .limit(1),
        // Only the target weight from her private clinical record, for the summary (INU-88).
        db.from('clinical_records').select('target_weight_kg').eq('patient_id', id).maybeSingle(),
      ])
      if (patient.error) fail(patient.error, doing)
      if (!patient.data) return null
      if (record.error) fail(record.error, doing)
      const target = (record.data as { target_weight_kg: number | string | null } | null)?.target_weight_kg ?? null
      // Supabase may send numeric columns as text.
      return {
        patient: patient.data as PatientDetail,
        plans: rows(plans, doing) as PatientPageData['plans'],
        measures: rows(measures, doing).map((m) => ({ ...(m as Measure), value: Number((m as Measure).value) })),
        doses: rows(doses, doing).map((d) => ({ ...(d as Dose), dose_mg: Number((d as Dose).dose_mg) })),
        feedback: rows(feedback, doing) as SentFeedback[],
        target_weight_kg: target === null ? null : Number(target),
      }
    },

    async saveConsults(id, dates) {
      const { error } = await db.from('patients').update(dates).eq('id', id)
      if (error) fail(error, 'guardar as datas das consultas')
    },

    async saveActivityLevel(id, level) {
      const { error } = await db.from('patients').update({ activity_level: level }).eq('id', id)
      if (error) fail(error, 'guardar o nível de atividade física')
    },
  }
}
