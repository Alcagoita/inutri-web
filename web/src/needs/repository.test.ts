import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseNeedsRepository } from './repository'
import type { NewAssessment } from './model'

// A small stand-in for the Supabase client: records calls, answers per table. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'delete', 'eq', 'in', 'order', 'limit', 'single', 'maybeSingle']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: answers[table]?.data ?? null, error: answers[table]?.error ?? null })
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const saved: NewAssessment = {
  assessed_on: '2026-12-05', weight_kg: 92.4, height_cm: 166, sex: 'female', age_years: 42, waist_cm: 96, activity_factor: 1.55,
  objective: 'lose', glp1: true, target_kcal: 1965, protein_pct: 25, carbs_pct: 45, fat_pct: 30,
}

describe('supabaseNeedsRepository', () => {
  it('loads the record, the level, the last confirmed weight and waist, and the calculations, numbers as numbers', async () => {
    const { db, calls } = fakeDb({
      clinical_records: { data: { birth_date: '1984-03-12', height_cm: '166.0', sex: 'female' } },
      patients: { data: { activity_level: 'moderate', on_glp1: true } },
      measurements: {
        data: [
          { measured_on: '2026-11-16', kind: 'weight', value: '86.1' },
          { measured_on: '2026-11-16', kind: 'waist', value: '96.0' },
          { measured_on: '2026-09-01', kind: 'weight', value: '92.4' },
        ],
      },
      nutrition_assessments: { data: [{ ...saved, id: 'a1', created_at: '2026-12-05T10:00:00Z', weight_kg: '92.4', waist_cm: null, activity_factor: '1.550', protein_pct: '25.0' }] },
    })
    const data = await supabaseNeedsRepository(db).load('p1')
    expect(data.record).toEqual({ birth_date: '1984-03-12', height_cm: 166, sex: 'female' })
    expect(data.activity_level).toBe('moderate')
    expect(data.on_glp1).toBe(true)
    expect(data.weight).toEqual({ value: 86.1, measured_on: '2026-11-16' })
    expect(data.waist).toEqual({ value: 96, measured_on: '2026-11-16' })
    expect(data.assessments[0]).toMatchObject({ weight_kg: 92.4, waist_cm: null, activity_factor: 1.55, protein_pct: 25 })
    expect(calls).toContainEqual({ table: 'measurements', op: 'eq', args: ['status', 'confirmed'] })
    expect(calls).toContainEqual({ table: 'measurements', op: 'order', args: ['measured_on', { ascending: false }] })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'eq', args: ['patient_id', 'p1'] })
  })

  it('no record yet and no measurements', async () => {
    const { db } = fakeDb({ patients: { data: { activity_level: null, on_glp1: false } }, measurements: { data: [] }, nutrition_assessments: { data: [] } })
    const data = await supabaseNeedsRepository(db).load('p1')
    expect(data).toMatchObject({ record: null, weight: null, waist: null, assessments: [] })
  })

  it('saves a calculation for the patient and deletes one saved by mistake', async () => {
    const { db, calls } = fakeDb()
    await supabaseNeedsRepository(db).save('p1', saved)
    await supabaseNeedsRepository(db).remove('a1')
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toEqual({ patient_id: 'p1', ...saved })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'eq', args: ['id', 'a1'] })
  })

  it('reads only the last calculation, newest first, numbers as numbers; null without one', async () => {
    const { db, calls } = fakeDb({
      nutrition_assessments: { data: { ...saved, id: 'a1', created_at: '2026-12-05T10:00:00Z', weight_kg: '92.4', fat_pct: '30.0' } },
    })
    expect(await supabaseNeedsRepository(db).latest('p1')).toMatchObject({ id: 'a1', weight_kg: 92.4, fat_pct: 30 })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'eq', args: ['patient_id', 'p1'] })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'order', args: ['assessed_on', { ascending: false }] })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'order', args: ['created_at', { ascending: false }] })
    expect(calls).toContainEqual({ table: 'nutrition_assessments', op: 'limit', args: [1] })
    expect(await supabaseNeedsRepository(fakeDb().db).latest('p1')).toBeNull()
  })

  it('reads only the sex and the birth date for the micronutrient targets; null without a record (INU-109)', async () => {
    const { db, calls } = fakeDb({ clinical_records: { data: { sex: 'female', birth_date: '1984-03-12' } } })
    expect(await supabaseNeedsRepository(db).person('p1')).toEqual({ sex: 'female', birth_date: '1984-03-12' })
    expect(calls).toContainEqual({ table: 'clinical_records', op: 'select', args: ['sex, birth_date'] })
    expect(calls).toContainEqual({ table: 'clinical_records', op: 'eq', args: ['patient_id', 'p1'] })
    expect(await supabaseNeedsRepository(fakeDb().db).person('p1')).toBeNull()
  })

  it('a refused session is a clear message', async () => {
    const { db } = fakeDb({ nutrition_assessments: { error: { code: '42501' } } })
    await expect(supabaseNeedsRepository(db).save('p1', saved)).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
  })
})
