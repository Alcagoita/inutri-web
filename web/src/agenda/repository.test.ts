import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { supabaseAgendaRepository } from './repository'
import type { AppointmentDraft } from './model'

type Call = { table: string; op: string; args: unknown[] }

// A small stand-in for the Supabase client: records calls, answers per table. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: Call[] = []
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'prof-1' } }, error: null }) },
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'gt', 'gte', 'lt', 'order']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) =>
        resolve({ data: answers[table]?.data ?? [], error: answers[table]?.error ?? null })
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const draft: AppointmentDraft = {
  patient_id: 'p1',
  consult_type_id: 't1',
  location_id: 'l1',
  starts_at: '2026-12-14T10:00:00.000Z',
  ends_at: '2026-12-14T11:00:00.000Z',
  price_eur: 60,
}

describe('supabaseAgendaRepository', () => {
  it('loads types, locations, every patient and the appointments of the range, with numeric prices', async () => {
    const { db, calls } = fakeDb({
      consult_types: { data: [{ id: 't1', name: 'Seguimento', duration_minutes: 30, price_eur: '40.00', active: true }] },
      locations: { data: [{ id: 'l1', kind: 'online', name: 'Video', address: null, meeting_url: 'https://video.example', active: true }] },
      patients: { data: [{ id: 'p1', name: 'Ana Exemplo', status: 'no_app' }] },
      appointments: { data: [{ ...draft, id: 'a1', price_eur: '60.00', status: 'confirmed' }] },
    })
    const data = await supabaseAgendaRepository(db).load('2026-12-14T00:00:00.000Z', '2026-12-15T00:00:00.000Z')
    expect(data.types[0].price_eur).toBe(40)
    expect(data.appointments[0].price_eur).toBe(60)
    expect(data.patients).toEqual([{ id: 'p1', name: 'Ana Exemplo', status: 'no_app' }])
    // No filter on the app status: she books for patients without the app too.
    expect(calls.filter((c) => c.table === 'patients').map((c) => c.op)).toEqual(['select', 'order'])
    expect(calls.find((c) => c.table === 'appointments' && c.op === 'gte')?.args).toEqual(['starts_at', '2026-12-14T00:00:00.000Z'])
    expect(calls.find((c) => c.table === 'appointments' && c.op === 'lt')?.args).toEqual(['starts_at', '2026-12-15T00:00:00.000Z'])
  })

  it('creates types and locations with her id, edits and archives them by id', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseAgendaRepository(db)
    await repo.saveType({ name: 'Seguimento', duration_minutes: 30, price_eur: null })
    await repo.saveType({ name: 'Seguimento', duration_minutes: 45, price_eur: 40 }, 't1')
    await repo.setTypeActive('t1', false)
    await repo.saveLocation({ kind: 'in_person', name: 'Consultório', address: 'Rua Inventada 1', meeting_url: null })
    await repo.setLocationActive('l1', true)
    expect(calls.filter((c) => c.op === 'insert').map((c) => [c.table, c.args[0]])).toEqual([
      ['consult_types', { name: 'Seguimento', duration_minutes: 30, price_eur: null, professional_id: 'prof-1' }],
      ['locations', { kind: 'in_person', name: 'Consultório', address: 'Rua Inventada 1', meeting_url: null, professional_id: 'prof-1' }],
    ])
    expect(calls.filter((c) => c.op === 'update').map((c) => [c.table, c.args[0]])).toEqual([
      ['consult_types', { name: 'Seguimento', duration_minutes: 45, price_eur: 40 }],
      ['consult_types', { active: false }],
      ['locations', { active: true }],
    ])
    expect(calls.filter((c) => c.op === 'eq').map((c) => c.args)).toEqual([['id', 't1'], ['id', 't1'], ['id', 'l1']])
  })

  it('books confirmed by the professional, moves without the patient and cancels', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseAgendaRepository(db)
    await repo.book(draft)
    await repo.move('a1', { ...draft, starts_at: '2026-12-14T15:00:00.000Z', ends_at: '2026-12-14T16:00:00.000Z' })
    await repo.cancel('a1')
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toEqual({ ...draft, professional_id: 'prof-1', status: 'confirmed', origin: 'professional' })
    const updates = calls.filter((c) => c.op === 'update').map((c) => c.args[0])
    expect(updates[0]).toEqual({
      consult_type_id: 't1', location_id: 'l1', starts_at: '2026-12-14T15:00:00.000Z', ends_at: '2026-12-14T16:00:00.000Z', price_eur: 60,
    })
    expect(updates[1]).toEqual({ status: 'cancelled' })
  })

  it("explains the database's overlap refusal in plain words", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db } = fakeDb({ appointments: { error: { code: '23P01', message: 'conflicting key value' } } })
    await expect(supabaseAgendaRepository(db).book(draft)).rejects.toEqual(
      new PatientsError('Já tem uma consulta a essa hora. Escolha outra hora.'),
    )
  })
})
