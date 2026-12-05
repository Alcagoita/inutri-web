import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { supabasePatientsRepository } from './repository'
import type { Patient } from './model'

// A small stand-in for the Supabase client: records calls, answers with `result`.
function fakeDb(result: { data?: unknown; error?: unknown } = {}, invokeError: unknown = null) {
  const calls: { table?: string; op: string; args: unknown[] }[] = []
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'insert', 'update', 'eq', 'not', 'order', 'range', 'single']) {
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args })
        return chain
      }
    }
    chain.then = (resolve: (v: unknown) => void) => resolve({ data: result.data ?? [], error: result.error ?? null })
    return chain
  }
  const db = {
    from: builder,
    auth: { getSession: async () => ({ data: { session: { user: { id: 'prof-1' } } } }) },
    functions: {
      invoke: async (name: string, options: unknown) => {
        calls.push({ op: 'invoke', args: [name, options] })
        return { data: null, error: invokeError }
      },
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const eva: Patient = {
  id: 'p2',
  name: 'Eva Lopes',
  email: 'eva.l@exemplo.pt',
  on_glp1: false,
  status: 'deactivated',
  invited_at: null,
  activated_at: null,
  next_consult_date: null,
  activity_level: null,
}

describe('supabasePatientsRepository', () => {
  it('creates the patient without the app, for the signed-in professional, and invites nobody', async () => {
    const { db, calls } = fakeDb({ data: { id: 'new-id' } })
    const id = await supabasePatientsRepository(db).create({
      name: 'Eva Lopes',
      email: null,
      on_glp1: false,
      first_consult_date: '2026-12-02',
    })
    expect(id).toBe('new-id')
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toEqual({
      name: 'Eva Lopes',
      email: null,
      on_glp1: false,
      first_consult_date: '2026-12-02',
      professional_id: 'prof-1',
    })
    expect(calls.some((c) => c.op === 'invoke')).toBe(false)
  })

  it('saves the email asked for the invite', async () => {
    const { db, calls } = fakeDb()
    await supabasePatientsRepository(db).setEmail('p2', 'eva.l@exemplo.pt')
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ email: 'eva.l@exemplo.pt' })
  })

  it('a repeated email is a clear message', async () => {
    const { db } = fakeDb({ error: { code: '23505', message: 'duplicate' } })
    await expect(
      supabasePatientsRepository(db).create({ name: 'A', email: 'a@exemplo.pt', on_glp1: false, first_consult_date: '2026-12-02' }),
    ).rejects.toThrow('Já existe uma paciente com este email.')
  })

  it('asks the invite function in the EU, with the patient id only', async () => {
    const { db, calls } = fakeDb()
    await supabasePatientsRepository(db).invite('p2')
    expect(calls.find((c) => c.op === 'invoke')?.args).toEqual([
      'invite-patient',
      { body: { patientId: 'p2' }, region: FunctionRegion.EuWest1 },
    ])
  })

  it('shows the function refusal in Portuguese', async () => {
    const refusal = new FunctionsHttpError(new Response(JSON.stringify({ ok: false, code: 'email_has_account' }), { status: 409 }))
    const { db } = fakeDb({}, refusal)
    await expect(supabasePatientsRepository(db).invite('p2')).rejects.toThrow('Este email já tem uma conta.')
  })

  it('reactivating gives back her status; deactivating keeps the row', async () => {
    const { db, calls } = fakeDb()
    await supabasePatientsRepository(db).setAccess(eva, true)
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ status: 'invited', deactivated_at: null })
    const second = fakeDb()
    await supabasePatientsRepository(second.db).setAccess({ ...eva, status: 'active' }, false)
    expect(second.calls.find((c) => c.op === 'update')?.args[0]).toMatchObject({ status: 'deactivated' })
    expect(second.calls.some((c) => c.op === 'delete')).toBe(false)
  })

  it('reads only confirmed weights and sent feedback, numbers as numbers', async () => {
    const { db, calls } = fakeDb({ data: [{ patient_id: 'p1', measured_on: '2026-11-01', value: '80.2' }] })
    const data = await supabasePatientsRepository(db).load()
    expect(data.weights[0].value).toBe(80.2)
    expect(calls).toContainEqual({ table: 'measurements', op: 'eq', args: ['status', 'confirmed'] })
    expect(calls).toContainEqual({ table: 'feedback', op: 'not', args: ['submitted_at', 'is', null] })
  })
})
