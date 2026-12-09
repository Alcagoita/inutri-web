import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseConsultRepository } from './repository'

// A small stand-in for the Supabase client. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'in']) {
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

describe('supabaseConsultRepository', () => {
  it('loads the notes and goals of one patient', async () => {
    const { db, calls } = fakeDb({
      clinical_notes: { data: [{ id: 'n1', consult_date: '2026-09-01', text: 'x', created_at: '2026-09-01T10:00:00Z' }] },
      consult_goals: { data: [] },
    })
    const out = await supabaseConsultRepository(db).load('pat-1')
    expect(out.notes).toHaveLength(1)
    expect(out.goals).toEqual([])
    for (const t of ['clinical_notes', 'consult_goals']) expect(calls).toContainEqual({ table: t, op: 'eq', args: ['patient_id', 'pat-1'] })
  })

  it('saves a consult: the new goals, the note, then one update per review state', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsultRepository(db).saveConsult('pat-1', {
      date: '2026-12-04',
      note: 'Boa semana.',
      goals: [
        { text: 'Comer devagar', position: 0 },
        { text: 'Caminhar', position: 1 },
      ],
      reviews: [
        { id: 'g1', review: 'went_well' },
        { id: 'g2', review: 'building' },
        { id: 'g3', review: 'went_well' },
      ],
    })
    const writes = calls.filter((c) => ['insert', 'update', 'in'].includes(c.op))
    expect(writes).toEqual([
      {
        table: 'consult_goals',
        op: 'insert',
        args: [
          [
            { patient_id: 'pat-1', consult_date: '2026-12-04', text: 'Comer devagar', position: 0 },
            { patient_id: 'pat-1', consult_date: '2026-12-04', text: 'Caminhar', position: 1 },
          ],
        ],
      },
      { table: 'clinical_notes', op: 'insert', args: [{ patient_id: 'pat-1', consult_date: '2026-12-04', text: 'Boa semana.' }] },
      { table: 'consult_goals', op: 'update', args: [{ review: 'went_well', reviewed_on: '2026-12-04' }] },
      { table: 'consult_goals', op: 'in', args: ['id', ['g1', 'g3']] },
      { table: 'consult_goals', op: 'update', args: [{ review: 'building', reviewed_on: '2026-12-04' }] },
      { table: 'consult_goals', op: 'in', args: ['id', ['g2']] },
    ])
  })

  it('a consult with only a review writes nothing else', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsultRepository(db).saveConsult('pat-1', { date: '2026-12-04', note: null, goals: [], reviews: [{ id: 'g1', review: 'next_time' }] })
    expect(calls.filter((c) => c.op === 'insert')).toEqual([])
    expect(calls).toContainEqual({ table: 'consult_goals', op: 'update', args: [{ review: 'next_time', reviewed_on: '2026-12-04' }] })
  })

  it('changes and deletes a note', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseConsultRepository(db)
    await repo.updateNote('n1', '2026-09-02', ' Mudada ')
    await repo.removeNote('n1')
    expect(calls).toContainEqual({ table: 'clinical_notes', op: 'update', args: [{ consult_date: '2026-09-02', text: 'Mudada' }] })
    expect(calls.some((c) => c.table === 'clinical_notes' && c.op === 'delete')).toBe(true)
  })

  it('a refused session says so, without the content', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db } = fakeDb({ consult_goals: { error: { code: '42501' } } })
    await expect(supabaseConsultRepository(db).load('pat-1')).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
    expect(spy).toHaveBeenCalledWith('carregar as consultas', '42501')
    spy.mockRestore()
  })
})
