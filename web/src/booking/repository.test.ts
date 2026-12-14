import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { BookingError, supabaseBookingRepository } from './repository'

// Made-up data only.
function fakeDb(invoke: { data?: unknown; error?: unknown }, rpc: { data?: unknown; error?: unknown } = {}) {
  const db = {
    functions: { invoke: vi.fn(async () => ({ data: invoke.data ?? null, error: invoke.error ?? null })) },
    rpc: vi.fn(async () => ({ data: rpc.data ?? null, error: rpc.error ?? null })),
    from: vi.fn(),
  }
  return db as unknown as SupabaseClient & typeof db
}

describe('supabaseBookingRepository', () => {
  it('reads the types and the free times through server functions only, never a table', async () => {
    const db = fakeDb({ data: { types: [{ id: 't1', name: 'Primeira consulta', duration_minutes: 60, price_eur: '50.00' }] } }, { data: [] })
    const repo = supabaseBookingRepository(db)
    expect((await repo.types('nutri-exemplo'))[0].price_eur).toBe(50)
    expect(db.functions.invoke).toHaveBeenCalledWith('public-booking', { body: { action: 'page', slug: 'nutri-exemplo' }, region: 'eu-west-1' })
    await repo.slots('nutri-exemplo', 't1', 'a', 'b')
    expect(db.rpc).toHaveBeenCalledWith('public_free_slots', { p_booking_slug: 'nutri-exemplo', p_consult_type_id: 't1', p_from: 'a', p_to: 'b' })
    expect(db.from).not.toHaveBeenCalled()
  })

  it('confirms with the token and gives the state', async () => {
    const db = fakeDb({ data: { state: 'already' } })
    expect(await supabaseBookingRepository(db).confirm('tok')).toBe('already')
  })

  it("keeps the server's refusal code and a message for the page", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new FunctionsHttpError(new Response(JSON.stringify({ code: 'too_many' }), { status: 429 }))
    const failure = await supabaseBookingRepository(fakeDb({ error })).types('x').catch((e) => e)
    expect(failure).toBeInstanceOf(BookingError)
    expect(failure.code).toBe('too_many')
    expect(failure.message).toMatch(/amanhã/)
    await expect(supabaseBookingRepository(fakeDb({}, { error: { code: 'x' } })).slots('x', 't', 'a', 'b')).rejects.toBeInstanceOf(BookingError)
  })
})
