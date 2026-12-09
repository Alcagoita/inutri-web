import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { REVIEWS, type ConsultGoal, type ConsultNote, type ConsultPlan } from './model'

/**
 * The consults of one patient (INU-91): private notes (`clinical_notes`, never read by the patient) and goals
 * (`consult_goals`, read by her in the app). The access rules allow writing both only to her professional, with the
 * login's second step, for every app status.
 */
export interface ConsultRepository {
  load(patientId: string): Promise<{ notes: ConsultNote[]; goals: ConsultGoal[] }>
  saveConsult(patientId: string, plan: ConsultPlan): Promise<void>
  updateNote(id: string, consult_date: string, text: string): Promise<void>
  removeNote(id: string): Promise<void>
}

type DbError = { code?: string; message?: string }

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) {
    // Only the error code goes to the console, never the notes or goals.
    console.error(doing, answer.error.code)
    if (answer.error.code === '42501' || answer.error.code === 'PGRST301')
      throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
    throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
  }
  return answer.data as T
}

export function supabaseConsultRepository(db: SupabaseClient): ConsultRepository {
  return {
    async load(patientId) {
      const doing = 'carregar as consultas'
      const [notes, goals] = await Promise.all([
        db.from('clinical_notes').select('id, consult_date, text, created_at').eq('patient_id', patientId),
        db.from('consult_goals').select('id, consult_date, text, position, review, reviewed_on, created_at').eq('patient_id', patientId),
      ])
      return { notes: check(notes, doing) as ConsultNote[], goals: check(goals, doing) as ConsultGoal[] }
    },

    async saveConsult(patientId, plan) {
      const doing = 'guardar a consulta'
      // New goals first (kept ones included), so a goal is never marked reviewed while its kept copy is missing.
      if (plan.goals.length)
        check(
          await db.from('consult_goals').insert(plan.goals.map((g) => ({ patient_id: patientId, consult_date: plan.date, text: g.text, position: g.position }))),
          doing,
        )
      if (plan.note) check(await db.from('clinical_notes').insert({ patient_id: patientId, consult_date: plan.date, text: plan.note }), doing)
      for (const review of REVIEWS) {
        const ids = plan.reviews.filter((r) => r.review === review).map((r) => r.id)
        if (ids.length) check(await db.from('consult_goals').update({ review, reviewed_on: plan.date }).in('id', ids), doing)
      }
    },

    async updateNote(id, consult_date, text) {
      check(await db.from('clinical_notes').update({ consult_date, text: text.trim() }).eq('id', id), 'guardar a nota')
    },

    async removeNote(id) {
      check(await db.from('clinical_notes').delete().eq('id', id), 'apagar a nota')
    },
  }
}
