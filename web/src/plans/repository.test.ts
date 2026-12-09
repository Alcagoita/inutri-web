import type { SupabaseClient } from '@supabase/supabase-js'
import { supabasePlanRepository } from './repository'
import type { PlanFood, Sheet } from './model'

// A small stand-in for the Supabase client: records calls, answers per table and operation. Made-up data only.
type Answer = { data?: unknown; error?: unknown }
function fakeDb(answers: Record<string, Answer | ((op: string[]) => Answer)>) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const ops: string[] = []
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'order', 'range', 'single']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          ops.push(op)
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) => {
        const a = answers[table]
        const answer = typeof a === 'function' ? a(ops) : a
        resolve({ data: answer?.data ?? null, error: answer?.error ?? null })
      }
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const oats: PlanFood = { id: 'f1', name: 'Flocos de aveia', source: 'insa', kcal: 380, protein_g: 13, carbs_g: 60, fat_g: 7, fibre_g: 10, sugars_g: 1, saturated_fat_g: 1.2, calcium_mg: 50 }
const sheet: Sheet = {
  start_date: '2026-12-18',
  end_date: '2027-01-14',
  medication_weekday: 2,
  note: '  Beber água ao longo do dia. ',
  meals: [
    { key: 'a', name: ' Pequeno-almoço ', items: [{ key: 'i1', food: oats, grams: '40,5' }], time: '08:00', patient_text: null, show_nutrition: true },
    { key: 'b', name: 'Lanche', items: [], time: '', patient_text: 'Uma peça de fruta à escolha.', show_nutrition: false },
  ],
}

const inserted = (calls: { table: string; op: string; args: unknown[] }[], table: string) =>
  calls.find((c) => c.table === table && c.op === 'insert')?.args[0]

describe('supabasePlanRepository', () => {
  it('lists a patient’s plans and their versions', async () => {
    const { db, calls } = fakeDb({
      plans: { data: [{ id: 'p1', start_date: '2026-11-20', end_date: '2026-12-17', medication_weekday: null }] },
      plan_versions: { data: [{ id: 'v1', plan_id: 'p1', version: 1, status: 'published' }] },
    })
    const out = await supabasePlanRepository(db).list('pat1')
    expect(out.plans).toHaveLength(1)
    expect(out.versions).toHaveLength(1)
    expect(calls).toContainEqual({ table: 'plans', op: 'eq', args: ['patient_id', 'pat1'] })
    expect(calls).toContainEqual({ table: 'plan_versions', op: 'in', args: ['plan_id', ['p1']] })
  })

  it('reads a version’s meals in order, with food values as numbers and grams as typed', async () => {
    const { db, calls } = fakeDb({
      plan_versions: { data: { note_to_patient: 'Olá' } },
      plan_meals: {
        data: [
          {
            id: 'm1',
            name: 'Almoço',
            position: 0,
            time: '13:30:00',
            patient_text: null,
            show_nutrition: false,
            plan_items: [{ id: 'i1', grams: '120.5', foods: { ...oats, kcal: '380', protein_g: '13.0', calcium_mg: '50.0', saturated_fat_g: null } }],
          },
        ],
      },
    })
    const out = await supabasePlanRepository(db).content('v1')
    expect(out.note).toBe('Olá')
    expect(out.meals[0].name).toBe('Almoço')
    expect(out.meals[0].items[0].grams).toBe('120,5')
    // The patient plan (INU-82): the time as the sheet keeps it, the text still following the calculations.
    expect(out.meals[0]).toMatchObject({ time: '13:30', patient_text: null, show_nutrition: false })
    expect(out.meals[0].items[0].food.kcal).toBe(380)
    // Micronutrients as numbers; an unknown value stays unknown (INU-85).
    expect(out.meals[0].items[0].food).toMatchObject({ calcium_mg: 50, saturated_fat_g: null, sugars_g: 1 })
    expect(calls).toContainEqual({ table: 'plan_meals', op: 'order', args: ['position'] })
  })

  it('a new plan: inserts the plan, version 1, the meals in order and their foods, then publishes', async () => {
    const { db, calls } = fakeDb({
      plans: { data: { id: 'p9' } },
      plan_versions: (ops) => ({ data: ops.includes('insert') ? { id: 'v9' } : null }),
      plan_meals: { data: [{ id: 'm1', position: 0 }, { id: 'm2', position: 1 }] },
    })
    const id = await supabasePlanRepository(db).save({
      patientId: 'pat1',
      planId: null,
      versions: [],
      sheet,
      publish: true,
      endOther: null,
    })
    expect(id).toBe('p9')
    expect(inserted(calls, 'plans')).toEqual({ start_date: '2026-12-18', end_date: '2027-01-14', medication_weekday: 2, patient_id: 'pat1' })
    expect(inserted(calls, 'plan_versions')).toEqual({ plan_id: 'p9', version: 1, note_to_patient: 'Beber água ao longo do dia.' })
    expect(inserted(calls, 'plan_meals')).toEqual([
      // The patient plan goes with each meal (INU-82): a meal that follows the calculations stores no text.
      { plan_version_id: 'v9', name: 'Pequeno-almoço', position: 0, time: '08:00', patient_text: null, show_nutrition: true },
      { plan_version_id: 'v9', name: 'Lanche', position: 1, time: null, patient_text: 'Uma peça de fruta à escolha.', show_nutrition: false },
    ])
    expect(inserted(calls, 'plan_items')).toEqual([{ plan_meal_id: 'm1', food_id: 'f1', grams: 40.5 }])
    const publish = calls.filter((c) => c.table === 'plan_versions' && c.op === 'update').at(-1)?.args[0] as Record<string, unknown>
    expect(publish.status).toBe('published')
    expect(typeof publish.published_at).toBe('string')
  })

  it('a draft is edited in place: its meals are replaced, nothing is published', async () => {
    const { db, calls } = fakeDb({ plan_meals: { data: [{ id: 'm1', position: 0 }, { id: 'm2', position: 1 }] } })
    await supabasePlanRepository(db).save({
      patientId: 'pat1',
      planId: 'p1',
      versions: [
        { id: 'v1', plan_id: 'p1', version: 1, status: 'published', note_to_patient: null, published_at: '2026-11-16T10:00:00Z' },
        { id: 'v2', plan_id: 'p1', version: 2, status: 'draft', note_to_patient: null, published_at: null },
      ],
      sheet,
      publish: false,
      endOther: null,
    })
    expect(inserted(calls, 'plans')).toBeUndefined()
    expect(inserted(calls, 'plan_versions')).toBeUndefined()
    expect(calls).toContainEqual({ table: 'plan_meals', op: 'eq', args: ['plan_version_id', 'v2'] })
    expect(calls.some((c) => c.table === 'plan_meals' && c.op === 'delete')).toBe(true)
    const updates = calls.filter((c) => c.table === 'plan_versions' && c.op === 'update')
    expect(updates.map((u) => u.args[0])).toEqual([{ note_to_patient: 'Beber água ao longo do dia.' }])
  })

  it('a published version is never changed: editing it makes version n + 1', async () => {
    const { db, calls } = fakeDb({
      plan_versions: (ops) => ({ data: ops.includes('insert') ? { id: 'v2' } : null }),
      plan_meals: { data: [{ id: 'm1', position: 0 }, { id: 'm2', position: 1 }] },
    })
    await supabasePlanRepository(db).save({
      patientId: 'pat1',
      planId: 'p1',
      versions: [{ id: 'v1', plan_id: 'p1', version: 1, status: 'published', note_to_patient: null, published_at: '2026-11-16T10:00:00Z' }],
      sheet,
      publish: false,
      endOther: null,
    })
    expect(inserted(calls, 'plan_versions')).toMatchObject({ plan_id: 'p1', version: 2 })
    expect(calls.some((c) => c.table === 'plan_meals' && c.op === 'delete')).toBe(false)
  })

  it('ends the other plan first, so the dates never overlap', async () => {
    const { db, calls } = fakeDb({
      plans: (ops) => ({ data: ops.includes('insert') ? { id: 'p9' } : null }),
      plan_versions: (ops) => ({ data: ops.includes('insert') ? { id: 'v9' } : null }),
      plan_meals: { data: [{ id: 'm1', position: 0 }, { id: 'm2', position: 1 }] },
    })
    await supabasePlanRepository(db).save({
      patientId: 'pat1',
      planId: null,
      versions: [],
      sheet,
      publish: false,
      endOther: { planId: 'p1', end_date: '2026-12-17' },
    })
    expect(calls[0]).toEqual({ table: 'plans', op: 'update', args: [{ end_date: '2026-12-17' }] })
    expect(calls[1]).toEqual({ table: 'plans', op: 'eq', args: ['id', 'p1'] })
  })

  it('errors become clear messages', async () => {
    const overlap = fakeDb({ plans: { error: { code: '23P01', message: 'conflicting key' } } })
    await expect(
      supabasePlanRepository(overlap.db).save({ patientId: 'x', planId: null, versions: [], sheet, publish: false, endOther: null }),
    ).rejects.toThrow('As datas coincidem com outro plano desta paciente.')
    const session = fakeDb({ plans: { error: { code: '42501', message: 'denied' } } })
    await expect(supabasePlanRepository(session.db).list('x')).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
  })
})
