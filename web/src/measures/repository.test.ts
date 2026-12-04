import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseMeasureRepository } from './repository'
import type { MeasureChanges } from './model'

// A small stand-in for the Supabase client: records calls, answers per table. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }>) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'order', 'single']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) =>
        resolve({ data: answers[table]?.data ?? null, error: answers[table]?.error ?? null })
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const none: MeasureChanges = { insert: [], update: [], remove: [], doseInsert: null, doseUpdate: null, doseRemove: null }

describe('supabaseMeasureRepository', () => {
  it('loads every measurement and dose, numbers as numbers, and the kg or % choice', async () => {
    const { db, calls } = fakeDb({
      patients: { data: { fat_mass_display: 'percent', muscle_mass_display: 'kg' } },
      measurements: { data: [{ id: 'm1', measured_on: '2026-11-20', kind: 'weight', value: '80.0', unit: 'kg', recorded_by: 'professional', status: 'confirmed' }] },
      doses: { data: [{ id: 'd1', taken_on: '2026-11-20', medication: 'semaglutido', dose_mg: '2.50' }] },
    })
    const out = await supabaseMeasureRepository(db).load('pat1')
    expect(out.measurements[0].value).toBe(80)
    expect(out.doses[0].dose_mg).toBe(2.5)
    expect(out.display).toEqual({ fat_mass: 'percent', muscle_mass: 'kg' })
    expect(calls).toContainEqual({ table: 'measurements', op: 'eq', args: ['patient_id', 'pat1'] })
    // Pending entries are read too: the table shows them as "por confirmar".
    expect(calls.some((c) => c.table === 'measurements' && c.op === 'eq' && c.args[0] === 'status')).toBe(false)
  })

  it('values recorded on the website are the professional’s, confirmed', async () => {
    const { db, calls } = fakeDb({})
    await supabaseMeasureRepository(db).save('pat1', {
      ...none,
      insert: [{ kind: 'weight', value: 80, unit: 'kg', measured_on: '2026-12-01' }],
      doseInsert: { taken_on: '2026-12-01', medication: 'semaglutido', dose_mg: 2.5 },
    })
    const row = (calls.find((c) => c.table === 'measurements' && c.op === 'insert')?.args[0] as Record<string, unknown>[])[0]
    expect(row).toMatchObject({ patient_id: 'pat1', kind: 'weight', value: 80, unit: 'kg', recorded_by: 'professional', status: 'confirmed' })
    expect(typeof row.confirmed_at).toBe('string')
    expect(calls.find((c) => c.table === 'doses' && c.op === 'insert')?.args[0]).toEqual({
      patient_id: 'pat1',
      taken_on: '2026-12-01',
      medication: 'semaglutido',
      dose_mg: 2.5,
    })
  })

  it('corrects and removes by id', async () => {
    const { db, calls } = fakeDb({})
    await supabaseMeasureRepository(db).save('pat1', {
      ...none,
      update: [{ id: 'm1', measured_on: '2026-12-02', value: 79.5, unit: 'kg' }],
      remove: ['m2', 'm3'],
      doseUpdate: { id: 'd1', taken_on: '2026-12-02', medication: 'semaglutido', dose_mg: 5 },
    })
    expect(calls).toContainEqual({ table: 'measurements', op: 'update', args: [{ measured_on: '2026-12-02', value: 79.5, unit: 'kg' }] })
    expect(calls).toContainEqual({ table: 'measurements', op: 'eq', args: ['id', 'm1'] })
    expect(calls).toContainEqual({ table: 'measurements', op: 'in', args: ['id', ['m2', 'm3']] })
    expect(calls).toContainEqual({ table: 'doses', op: 'update', args: [{ taken_on: '2026-12-02', medication: 'semaglutido', dose_mg: 5 }] })
    expect(calls.some((c) => c.op === 'insert')).toBe(false)
  })

  it('saves the kg or % choice on the patient', async () => {
    const { db, calls } = fakeDb({})
    await supabaseMeasureRepository(db).setDisplay('pat1', 'muscle_mass', 'percent')
    expect(calls).toContainEqual({ table: 'patients', op: 'update', args: [{ muscle_mass_display: 'percent' }] })
  })

  it('a refused session is a clear message', async () => {
    const { db } = fakeDb({ patients: { error: { code: '42501', message: 'denied' } } })
    await expect(supabaseMeasureRepository(db).load('x')).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
  })
})
