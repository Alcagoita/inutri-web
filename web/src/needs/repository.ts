import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type { ClinicalRecord, Sex } from '../clinical/model'
import type { Assessment, NewAssessment, StartingData } from './model'

/**
 * The "Cálculos" tab (INU-78; "Necessidades" until INU-85). The access rules allow it only to the patient's professional, with the login's
 * second step, for every app status; the patient never reads or writes a calculation (INU-77).
 */
export interface NeedsRepository {
  /** What the form starts from, and the saved calculations. */
  load(patientId: string): Promise<StartingData & { assessments: Assessment[] }>
  /** The last calculation saved, for the top of the plan sheet (INU-85); null without one. */
  latest(patientId: string): Promise<Assessment | null>
  /** The sex and birth date on the clinical record, for the micronutrient targets (INU-109); null without a record. */
  person(patientId: string): Promise<Pick<ClinicalRecord, 'sex' | 'birth_date'> | null>
  save(patientId: string, assessment: NewAssessment): Promise<void>
  /** Only to delete a calculation saved by mistake: a saved calculation is never changed. */
  remove(id: string): Promise<void>
}

type DbError = { code?: string; message?: string }

function fail(error: DbError, doing: string): never {
  // Only the error code goes to the console, never health data.
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301') throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const NUMERIC = ['weight_kg', 'height_cm', 'waist_cm', 'activity_factor', 'protein_pct', 'carbs_pct', 'fat_pct'] as const

const COLUMNS =
  'id, assessed_on, weight_kg, height_cm, sex, age_years, waist_cm, activity_factor, objective, glp1, target_kcal, protein_pct, carbs_pct, fat_pct, created_at'

/** Supabase may send numeric columns as text. */
function toAssessment(a: Record<string, unknown>): Assessment {
  const out: Record<string, unknown> = { ...a }
  for (const key of NUMERIC) out[key] = a[key] === null ? null : Number(a[key])
  return out as unknown as Assessment
}

export function supabaseNeedsRepository(db: SupabaseClient): NeedsRepository {
  return {
    async load(patientId) {
      const doing = 'carregar os cálculos'
      const [record, patient, measures, assessments] = await Promise.all([
        db.from('clinical_records').select('birth_date, height_cm, sex').eq('patient_id', patientId).maybeSingle(),
        db.from('patients').select('activity_level, on_glp1').eq('id', patientId).single(),
        // Only confirmed values, newest first.
        db
          .from('measurements')
          .select('measured_on, kind, value')
          .eq('patient_id', patientId)
          .in('kind', ['weight', 'waist'])
          .eq('status', 'confirmed')
          .order('measured_on', { ascending: false }),
        db
          .from('nutrition_assessments')
          .select(COLUMNS)
          .eq('patient_id', patientId)
          .order('assessed_on', { ascending: false }),
      ])
      const r = check(record, doing) as { birth_date: string | null; height_cm: number | string | null; sex: Sex | null } | null
      const p = check(patient, doing) as Pick<StartingData, 'activity_level' | 'on_glp1'>
      const m = (check(measures, doing) as { measured_on: string; kind: 'weight' | 'waist'; value: number | string }[]).map((x) => ({
        ...x,
        value: Number(x.value),
      }))
      const last = (kind: 'weight' | 'waist') => {
        const found = m.find((x) => x.kind === kind)
        return found ? { value: found.value, measured_on: found.measured_on } : null
      }
      const list = (check(assessments, doing) as Record<string, unknown>[]).map(toAssessment)
      return {
        record: r ? { ...r, height_cm: r.height_cm === null ? null : Number(r.height_cm) } : null,
        activity_level: p.activity_level,
        on_glp1: p.on_glp1,
        weight: last('weight'),
        waist: last('waist'),
        assessments: list,
      }
    },

    async latest(patientId) {
      const found = check(
        await db
          .from('nutrition_assessments')
          .select(COLUMNS)
          .eq('patient_id', patientId)
          .order('assessed_on', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        'carregar o último cálculo',
      ) as Record<string, unknown> | null
      return found ? toAssessment(found) : null
    },

    async person(patientId) {
      return check(
        await db.from('clinical_records').select('sex, birth_date').eq('patient_id', patientId).maybeSingle(),
        'carregar o género e a data de nascimento',
      ) as Pick<ClinicalRecord, 'sex' | 'birth_date'> | null
    },

    async save(patientId, assessment) {
      check(await db.from('nutrition_assessments').insert({ patient_id: patientId, ...assessment }), 'guardar o cálculo')
    },

    async remove(id) {
      check(await db.from('nutrition_assessments').delete().eq('id', id), 'apagar o cálculo')
    },
  }
}
