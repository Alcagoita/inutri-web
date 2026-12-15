import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { supabaseAgendaRepository } from './repository'
import type { AppointmentDraft } from './model'

type Call = { table: string; op: string; args: unknown[] }

// A small stand-in for the Supabase client: records calls, answers per table. Made-up data only.
function fakeDb(
  answers: Record<string, { data?: unknown; error?: unknown }> = {},
  invoke: (name: string, options: unknown) => Promise<{ data: unknown; error: unknown }> = async () => ({ data: null, error: null }),
) {
  const calls: Call[] = []
  const db = {
    rpc: async (name: string, args: unknown) => {
      calls.push({ table: name, op: 'rpc', args: [args] })
      return { data: answers[name]?.data ?? null, error: answers[name]?.error ?? null }
    },
    functions: { invoke: vi.fn(invoke) },
    auth: { getUser: async () => ({ data: { user: { id: 'prof-1' } }, error: null }) },
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'gt', 'gte', 'lt', 'order']) {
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

  it('reads the requests, from the app and the public page, that have not ended, whatever their day', async () => {
    const { db, calls } = fakeDb({ appointments: { data: [{ ...draft, id: 'r1', price_eur: '40.00', status: 'requested' }] } })
    const data = await supabaseAgendaRepository(db).load('2026-12-14T00:00:00.000Z', '2026-12-15T00:00:00.000Z')
    expect(data.requests[0]).toMatchObject({ id: 'r1', price_eur: 40 })
    const eqs = calls.filter((c) => c.table === 'appointments' && c.op === 'eq').map((c) => c.args)
    expect(eqs).toEqual([['status', 'requested']])
    expect(calls.find((c) => c.table === 'appointments' && c.op === 'gt')?.args[0]).toBe('ends_at')
  })

  it('reads the periods with their types, in HH:MM', async () => {
    const { db } = fakeDb({
      availability: {
        data: [{
          id: 'av1', location_id: 'l1', on_date: null, weekday: 0, valid_from: '2026-12-14', valid_until: null,
          starts_at: '09:00:00', ends_at: '13:00:00', availability_consult_types: [{ consult_type_id: 't1' }, { consult_type_id: 't2' }],
        }],
      },
    })
    expect(await supabaseAgendaRepository(db).periods()).toEqual([{
      id: 'av1', location_id: 'l1', on_date: null, weekday: 0, valid_from: '2026-12-14', valid_until: null,
      starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t1', 't2'],
    }])
  })

  const period = {
    location_id: 'l1', on_date: null, weekday: 2, valid_from: '2026-12-14', valid_until: null,
    starts_at: '09:00', ends_at: '13:00', consult_type_ids: ['t1', 't2'],
  }

  it('opens a period with her id and its types, and closes it by id', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseAgendaRepository(db)
    await repo.savePeriod(period)
    await repo.removePeriod('av9')
    const inserts = calls.filter((c) => c.op === 'insert')
    const { consult_type_ids: _types, ...row } = period
    expect(inserts[0].table).toBe('availability')
    expect(inserts[0].args[0]).toEqual({ ...row, id: expect.any(String), professional_id: 'prof-1' })
    const id = (inserts[0].args[0] as { id: string }).id
    expect(inserts[1]).toEqual({
      table: 'availability_consult_types', op: 'insert',
      args: [[{ availability_id: id, consult_type_id: 't1' }, { availability_id: id, consult_type_id: 't2' }]],
    })
    expect(calls.filter((c) => c.op === 'delete').map((c) => c.table)).toEqual(['availability'])
    expect(calls.filter((c) => c.op === 'eq').at(-1)?.args).toEqual(['id', 'av9'])
  })

  it('takes the period away again when its types cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db, calls } = fakeDb({ availability_consult_types: { error: { code: '42501' } } })
    await expect(supabaseAgendaRepository(db).savePeriod(period)).rejects.toEqual(
      new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.'),
    )
    const id = (calls.find((c) => c.op === 'insert')?.args[0] as { id: string }).id
    expect(calls.filter((c) => c.op === 'delete').map((c) => c.table)).toEqual(['availability'])
    expect(calls.filter((c) => c.op === 'eq').at(-1)?.args).toEqual(['id', id])
  })

  it('decides through the server function in the EU, and says whether the email left', async () => {
    const { db } = fakeDb({}, async () => ({ data: { ok: true, emailSent: false }, error: null }))
    expect(await supabaseAgendaRepository(db).decide('r1', 'declined', 'Nesse dia não posso.')).toEqual({ emailSent: false })
    expect(db.functions.invoke).toHaveBeenCalledWith('decide-appointment', {
      body: { appointmentId: 'r1', decision: 'declined', message: 'Nesse dia não posso.' },
      region: 'eu-west-1',
    })
  })

  it('sends the chosen patient only when approving a public request (INU-98)', async () => {
    const { db } = fakeDb({}, async () => ({ data: { ok: true, emailSent: true }, error: null }))
    await supabaseAgendaRepository(db).decide('r1', 'confirmed', null, 'new')
    expect(db.functions.invoke).toHaveBeenCalledWith('decide-appointment', {
      body: { appointmentId: 'r1', decision: 'confirmed', message: null, patient: 'new' },
      region: 'eu-west-1',
    })
  })

  it("explains the server function's refusal", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const refused = new FunctionsHttpError(new Response(JSON.stringify({ ok: false, code: 'not_requested' }), { status: 409 }))
    const { db } = fakeDb({}, async () => ({ data: null, error: refused }))
    await expect(supabaseAgendaRepository(db).decide('r1', 'confirmed', null)).rejects.toEqual(
      new PatientsError('Este pedido já não está à espera: a paciente cancelou-o ou já foi decidido.'),
    )
  })

  it('reads only those still on the waiting list, in the order they joined', async () => {
    const row = {
      id: 'w1', patient_id: 'p1', consult_type_id: 't1', until_date: '2026-12-22', created_at: '2026-12-10T10:00:00+00:00',
      status: 'waiting', offered_at: null, offered_starts_at: null,
    }
    const { db, calls } = fakeDb({ waitlist: { data: [row] } })
    expect((await supabaseAgendaRepository(db).waitlist()).entries).toEqual([row])
    expect(calls.find((c) => c.table === 'waitlist' && c.op === 'in')?.args).toEqual(['status', ['waiting', 'offered']])
    expect(calls.find((c) => c.table === 'waitlist' && c.op === 'order')?.args).toEqual(['created_at'])
  })

  it('asks the database for the free times and to offer one', async () => {
    const slot = { starts_at: '2026-12-18T10:00:00+00:00', ends_at: '2026-12-18T11:00:00+00:00', location_id: 'l1' }
    const { db, calls } = fakeDb({ free_slots: { data: [slot] }, offer_waitlist_time: { data: true } })
    const repo = supabaseAgendaRepository(db)
    expect(await repo.freeSlots('t1', '2026-12-14T12:00:00.000Z', '2026-12-22T00:00:00.000Z')).toEqual([slot])
    expect(await repo.offerTime('w1', slot.starts_at)).toEqual({ emailQueued: true })
    expect(calls.filter((c) => c.op === 'rpc').map((c) => c.args[0])).toEqual([
      { p_professional_id: 'prof-1', p_consult_type_id: 't1', p_from: '2026-12-14T12:00:00.000Z', p_to: '2026-12-22T00:00:00.000Z' },
      { p_waitlist_id: 'w1', p_starts_at: slot.starts_at },
    ])
  })

  it('explains why a time cannot be offered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const taken = fakeDb({ offer_waitlist_time: { error: { code: 'PT409' } } })
    await expect(supabaseAgendaRepository(taken.db).offerTime('w1', '2026-12-18T10:00:00.000Z')).rejects.toEqual(
      new PatientsError('Essa hora já não está livre. Escolha outra hora.'),
    )
    const gone = fakeDb({ offer_waitlist_time: { error: { code: 'PT404' } } })
    await expect(supabaseAgendaRepository(gone.db).offerTime('w1', '2026-12-18T10:00:00.000Z')).rejects.toEqual(
      new PatientsError('Esta paciente já não está na lista de espera.'),
    )
  })
})
