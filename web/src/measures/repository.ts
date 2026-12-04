import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type { Display, DoseRecord, MassDisplay, MassKind, MeasureChanges, Measurement } from './model'

/** What the evolution section (INU-13) reads and writes. The access rules allow it only for the professional's own patients. */
export interface MeasureRepository {
  /** Every measurement (confirmed and pending), every dose, and the patient's kg or % choice. */
  load(patientId: string): Promise<{ measurements: Measurement[]; doses: DoseRecord[]; display: Display }>
  /** Values recorded on the website are the professional's, so they are confirmed. */
  save(patientId: string, changes: MeasureChanges): Promise<void>
  setDisplay(patientId: string, kind: MassKind, unit: MassDisplay): Promise<void>
}

type DbError = { code?: string; message: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

export function supabaseMeasureRepository(db: SupabaseClient): MeasureRepository {
  return {
    async load(patientId) {
      const doing = 'carregar as medições'
      const [patient, measurements, doses] = await Promise.all([
        db.from('patients').select('fat_mass_display, muscle_mass_display').eq('id', patientId).single(),
        db
          .from('measurements')
          .select('id, measured_on, kind, value, unit, recorded_by, status')
          .eq('patient_id', patientId)
          .order('measured_on'),
        db.from('doses').select('id, taken_on, medication, dose_mg').eq('patient_id', patientId).order('taken_on'),
      ])
      const p = check(patient, doing) as { fat_mass_display: MassDisplay; muscle_mass_display: MassDisplay }
      // Supabase may send numeric columns as text.
      return {
        measurements: (check(measurements, doing) as Measurement[]).map((m) => ({ ...m, value: Number(m.value) })),
        doses: (check(doses, doing) as DoseRecord[]).map((d) => ({ ...d, dose_mg: Number(d.dose_mg) })),
        display: { fat_mass: p.fat_mass_display, muscle_mass: p.muscle_mass_display },
      }
    },

    async save(patientId, c) {
      const doing = 'guardar o registo'
      const confirmed_at = new Date().toISOString()
      if (c.remove.length) check(await db.from('measurements').delete().in('id', c.remove), doing)
      for (const u of c.update)
        check(
          await db.from('measurements').update({ measured_on: u.measured_on, value: u.value, unit: u.unit }).eq('id', u.id),
          doing,
        )
      if (c.insert.length)
        check(
          await db.from('measurements').insert(
            c.insert.map((e) => ({
              patient_id: patientId,
              measured_on: e.measured_on,
              kind: e.kind,
              value: e.value,
              unit: e.unit,
              recorded_by: 'professional',
              status: 'confirmed',
              confirmed_at,
            })),
          ),
          doing,
        )
      if (c.doseRemove) check(await db.from('doses').delete().eq('id', c.doseRemove), doing)
      if (c.doseUpdate) {
        const { id, ...dose } = c.doseUpdate
        check(await db.from('doses').update(dose).eq('id', id), doing)
      }
      if (c.doseInsert) check(await db.from('doses').insert({ patient_id: patientId, ...c.doseInsert }), doing)
    },

    async setDisplay(patientId, kind, unit) {
      const column = kind === 'fat_mass' ? 'fat_mass_display' : 'muscle_mass_display'
      check(await db.from('patients').update({ [column]: unit }).eq('id', patientId), 'guardar a unidade')
    },
  }
}
