import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { COLUMNS as REQUEST_COLUMNS } from '../privacy/repository'
import type { DataRequest } from '../privacy/requests'
import {
  stateKey,
  stateQuestions,
  type FeedbackRow,
  type PatientMeasurement,
  type PendingScan,
  type ReportPatient,
  type State,
  type StateMap,
} from './model'

export interface ReportsData {
  patients: ReportPatient[]
  feedback: FeedbackRow[]
  measurements: PatientMeasurement[]
  scans: PendingScan[]
  states: StateMap
  /** Requests for a copy of the data or to delete the account, sent from the app (INU-22). */
  requests: DataRequest[]
}

/** What the reports page (INU-14) reads and writes. The access rules allow only the professional's own patients. */
export interface ReportsRepository {
  load(): Promise<ReportsData>
  markRead(feedbackId: string): Promise<void>
  /** One short reply per feedback; writing it again replaces it. */
  reply(feedbackId: string, text: string): Promise<void>
  confirm(measurementId: string): Promise<void>
  correct(measurementId: string, value: number): Promise<void>
  markRequestHandled(requestId: string): Promise<void>
}

type DbError = { code?: string; message?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301') throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

/** How far back the list goes. */
const DAYS = 60

export function supabaseReportsRepository(db: SupabaseClient, now: () => Date = () => new Date()): ReportsRepository {
  // feedback_state is immutable: each (question, value) is asked once.
  const cache: StateMap = new Map()

  async function states(feedback: FeedbackRow[]): Promise<StateMap> {
    const pairs = new Map<string, { question: string; value: string }>()
    for (const f of feedback) for (const p of stateQuestions(f.answers)) pairs.set(stateKey(p.question, p.value), p)
    const missing = [...pairs.entries()].filter(([k]) => !cache.has(k))
    await Promise.all(
      missing.map(async ([k, p]) => {
        const answer = await db.rpc('feedback_state', { p_question: p.question, p_value: p.value })
        cache.set(k, (check(answer, 'carregar os estados do feedback') as State | null) ?? null)
      }),
    )
    return cache
  }

  return {
    async load() {
      const doing = 'carregar os relatórios'
      const since = new Date(now().getTime() - DAYS * 86_400_000).toISOString()
      const [patients, feedback, measurements, pending, requests] = await Promise.all([
        db.from('patients').select('id, name, first_consult_date').order('name'),
        db
          .from('feedback')
          .select('id, patient_id, week_start, week_end, on_glp1, answers, submitted_at, read_at, reply, replied_at')
          .not('submitted_at', 'is', null)
          .gte('submitted_at', since),
        // Every measurement of her patients: the patient's own entries become reports, the rest is the comparison.
        db.from('measurements').select('id, patient_id, measured_on, kind, value, unit, recorded_by, status, created_at'),
        // Products the app does not know yet (scanned, not linked to a food).
        db.from('products').select('barcode').eq('status', 'pending'),
        // Data requests: every open one, and handled ones from the last weeks.
        db.from('data_requests').select(REQUEST_COLUMNS).or(`handled_at.is.null,created_at.gte."${since}"`),
      ])
      const barcodes = (check(pending, doing) as { barcode: string }[]).map((p) => p.barcode)
      // Scans have no foreign key to products, so they are read by barcode.
      const scans = barcodes.length
        ? (check(
            await db.from('product_scans').select('id, patient_id, barcode, scanned_at').in('barcode', barcodes),
            doing,
          ) as PendingScan[])
        : []
      const f = check(feedback, doing) as FeedbackRow[]
      const all = (check(measurements, doing) as PatientMeasurement[]).map((m) => ({ ...m, value: Number(m.value) }))
      return {
        patients: check(patients, doing) as ReportPatient[],
        feedback: f,
        // Patient entries: all pending ones, and confirmed ones from the last weeks; professional ones for comparing.
        measurements: all.filter((m) => m.recorded_by === 'professional' || m.status === 'pending' || m.created_at >= since),
        scans,
        states: await states(f),
        requests: check(requests, doing) as DataRequest[],
      }
    },

    async markRead(id) {
      check(await db.from('feedback').update({ read_at: now().toISOString() }).eq('id', id).is('read_at', null), 'marcar como lido')
    },

    async reply(id, text) {
      const at = now().toISOString()
      check(await db.from('feedback').update({ reply: text.trim(), replied_at: at }).eq('id', id), 'enviar a resposta')
    },

    async confirm(id) {
      check(await db.from('measurements').update({ status: 'confirmed', confirmed_at: now().toISOString() }).eq('id', id), 'confirmar a medição')
    },

    async correct(id, value) {
      check(
        await db.from('measurements').update({ value, status: 'confirmed', confirmed_at: now().toISOString() }).eq('id', id),
        'corrigir a medição',
      )
    },

    async markRequestHandled(id) {
      check(
        await db.from('data_requests').update({ handled_at: now().toISOString() }).eq('id', id).is('handled_at', null),
        'marcar o pedido como tratado',
      )
    },
  }
}
