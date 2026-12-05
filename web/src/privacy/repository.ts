import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type { DataRequest } from './requests'

/** Data requests (INU-22). The access rules allow only the professional's own patients, with the second step. */
export interface DataRequestsRepository {
  /** A patient's requests, newest first. */
  list(patientId: string): Promise<DataRequest[]>
  /** Sets handled_at; a request already handled is left as it is. */
  markHandled(requestId: string): Promise<void>
}

type DbError = { code?: string; message?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301') throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

export const COLUMNS = 'id, patient_id, kind, created_at, handled_at'

export function supabaseDataRequestsRepository(db: SupabaseClient, now: () => Date = () => new Date()): DataRequestsRepository {
  return {
    async list(patientId) {
      const answer = await db.from('data_requests').select(COLUMNS).eq('patient_id', patientId).order('created_at', { ascending: false })
      if (answer.error) fail(answer.error, 'carregar os pedidos de dados')
      return (answer.data ?? []) as DataRequest[]
    },

    async markHandled(id) {
      const answer = await db.from('data_requests').update({ handled_at: now().toISOString() }).eq('id', id).is('handled_at', null)
      if (answer.error) fail(answer.error, 'marcar o pedido como tratado')
    },
  }
}
