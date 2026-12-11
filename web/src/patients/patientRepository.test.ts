import type { SupabaseClient } from '@supabase/supabase-js'
import { supabasePatientRepository } from './patientRepository'

// A small stand-in for the Supabase client: records calls, answers per table. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }>) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'update', 'eq', 'in', 'not', 'order', 'limit', 'maybeSingle']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) =>
        resolve({ data: answers[table]?.data ?? (table === 'patients' ? null : []), error: answers[table]?.error ?? null })
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

describe('supabasePatientRepository', () => {
  it('reads one patient, confirmed weight and waist, the last dose and the last sent feedback, numbers as numbers', async () => {
    const { db, calls } = fakeDb({
      patients: { data: { id: 'p1', name: 'Ana Martins', status: 'no_app', first_consult_date: '2026-11-20' } },
      measurements: { data: [{ measured_on: '2026-11-20', kind: 'weight', value: '70.0' }] },
      doses: { data: [{ taken_on: '2026-11-20', medication: 'semaglutido', dose_mg: '2.50' }] },
    })
    const data = await supabasePatientRepository(db).load('p1')
    expect(data?.measures[0].value).toBe(70)
    expect(data?.doses[0].dose_mg).toBe(2.5)
    expect(calls).toContainEqual({ table: 'patients', op: 'eq', args: ['id', 'p1'] })
    expect(calls).toContainEqual({ table: 'measurements', op: 'eq', args: ['status', 'confirmed'] })
    expect(calls).toContainEqual({ table: 'measurements', op: 'in', args: ['kind', ['weight', 'waist']] })
    expect(calls).toContainEqual({ table: 'feedback', op: 'not', args: ['submitted_at', 'is', null] })
    expect(calls).toContainEqual({ table: 'doses', op: 'limit', args: [1] })
  })

  it('reads only the target weight from her clinical record, as a number (INU-88)', async () => {
    const { db, calls } = fakeDb({
      patients: { data: { id: 'p1', name: 'Ana Martins', status: 'no_app' } },
      clinical_records: { data: { target_weight_kg: '78.0' } },
    })
    const data = await supabasePatientRepository(db).load('p1')
    expect(data?.target_weight_kg).toBe(78)
    expect(calls).toContainEqual({ table: 'clinical_records', op: 'select', args: ['target_weight_kg'] })
    expect(calls).toContainEqual({ table: 'clinical_records', op: 'eq', args: ['patient_id', 'p1'] })
  })

  it('without a clinical record there is no target weight', async () => {
    const { db } = fakeDb({ patients: { data: { id: 'p1', name: 'Ana Martins', status: 'no_app' } }, clinical_records: { data: null } })
    expect((await supabasePatientRepository(db).load('p1'))?.target_weight_kg).toBeNull()
  })

  it('a patient that is not hers is null', async () => {
    const { db } = fakeDb({})
    expect(await supabasePatientRepository(db).load('x')).toBeNull()
  })

  it('saves both consult dates', async () => {
    const { db, calls } = fakeDb({})
    await supabasePatientRepository(db).saveConsults('p1', { first_consult_date: '2026-11-18', next_consult_date: null })
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ first_consult_date: '2026-11-18', next_consult_date: null })
  })

  it('saves the activity level, or clears it (INU-68)', async () => {
    const { db, calls } = fakeDb({})
    await supabasePatientRepository(db).saveActivityLevel('p1', 'moderate')
    await supabasePatientRepository(db).saveActivityLevel('p1', null)
    expect(calls.filter((c) => c.op === 'update').map((c) => c.args[0])).toEqual([{ activity_level: 'moderate' }, { activity_level: null }])
    expect(calls).toContainEqual({ table: 'patients', op: 'eq', args: ['id', 'p1'] })
  })

  it('reads the activity level with her page', async () => {
    const { db, calls } = fakeDb({ patients: { data: { id: 'p1', name: 'Ana Martins', status: 'no_app', activity_level: 'intense' } } })
    const data = await supabasePatientRepository(db).load('p1')
    expect(data?.patient.activity_level).toBe('intense')
    expect(String(calls.find((c) => c.table === 'patients' && c.op === 'select')?.args[0])).toContain('activity_level')
  })

  it('a refused session is a clear message', async () => {
    const { db } = fakeDb({ patients: { error: { code: '42501', message: 'denied' } } })
    await expect(supabasePatientRepository(db).saveConsults('p1', { first_consult_date: '2026-11-18', next_consult_date: null })).rejects.toThrow(
      'A sessão terminou ou não tem acesso. Entre de novo.',
    )
  })
})
