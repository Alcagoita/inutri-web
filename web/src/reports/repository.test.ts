import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseReportsRepository } from './repository'
import { feedbackAna, measure } from './fixtures'

type Call = { table?: string; op: string; args: unknown[] }

// A small stand-in for the Supabase client: records calls, answers per table.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }>, state: (q: string, v: string) => string | null = () => 'correu_bem') {
  const calls: Call[] = []
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'update', 'eq', 'is', 'in', 'not', 'gte', 'order', 'or']) {
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args })
        return chain
      }
    }
    chain.then = (resolve: (v: unknown) => void) => resolve({ data: answers[table]?.data ?? [], error: answers[table]?.error ?? null })
    return chain
  }
  const db = {
    from: builder,
    rpc: async (name: string, args: { p_question: string; p_value: string }) => {
      calls.push({ op: 'rpc', args: [name, args] })
      return { data: state(args.p_question, args.p_value), error: null }
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const now = () => new Date('2026-12-04T15:00:00Z')

describe('supabaseReportsRepository', () => {
  it('loads feedback from the last 60 days, the scans of unknown products, and each state once', async () => {
    const { db, calls } = fakeDb({
      patients: { data: [{ id: 'p1', name: 'Ana Exemplo', first_consult_date: '2026-09-01' }] },
      feedback: { data: [feedbackAna, { ...feedbackAna, id: 'f2' }] },
      measurements: {
        data: [
          { ...measure({}), value: '79.4' },
          measure({ id: 'old', status: 'confirmed', created_at: '2026-08-01T00:00:00Z' }),
          measure({ id: 'prof', recorded_by: 'professional', status: 'confirmed', created_at: '2026-08-01T00:00:00Z' }),
        ],
      },
      products: { data: [{ barcode: '5601234567890' }] },
      product_scans: { data: [{ id: 's1', patient_id: 'p1', barcode: '5601234567890', scanned_at: '2026-12-02T18:00:00Z' }] },
      data_requests: { data: [{ id: 'r1', patient_id: 'p1', kind: 'export', created_at: '2026-12-03T10:00:00Z', handled_at: null }] },
    })
    const repo = supabaseReportsRepository(db, now)
    const data = await repo.load()
    // Data requests (INU-22): every open one, and handled ones from the same 60 days.
    expect(calls.find((c) => c.table === 'data_requests' && c.op === 'or')?.args).toEqual([
      'handled_at.is.null,created_at.gte."2026-10-05T15:00:00.000Z"',
    ])
    expect(data.requests).toHaveLength(1)
    expect(calls.find((c) => c.table === 'feedback' && c.op === 'gte')?.args).toEqual(['submitted_at', '2026-10-05T15:00:00.000Z'])
    expect(calls.find((c) => c.table === 'products' && c.op === 'eq')?.args).toEqual(['status', 'pending'])
    expect(calls.find((c) => c.table === 'product_scans' && c.op === 'in')?.args).toEqual(['barcode', ['5601234567890']])
    expect(data.scans).toHaveLength(1)
    expect(data.measurements.map((m) => m.id)).toEqual(['m1', 'prof'])
    expect(data.measurements[0].value).toBe(79.4)
    // Two feedbacks with the same answers: three distinct pairs, asked once each.
    expect(calls.filter((c) => c.op === 'rpc')).toHaveLength(3)
    expect(data.states.get('adesao_dias=5')).toBe('correu_bem')
    await repo.load()
    expect(calls.filter((c) => c.op === 'rpc')).toHaveLength(3)
  })

  it('reads no scans when no product is pending', async () => {
    const { db, calls } = fakeDb({ products: { data: [] } })
    expect((await supabaseReportsRepository(db, now).load()).scans).toEqual([])
    expect(calls.some((c) => c.table === 'product_scans')).toBe(false)
  })

  it('marks a feedback read only once', async () => {
    const { db, calls } = fakeDb({})
    await supabaseReportsRepository(db, now).markRead('f1')
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ read_at: '2026-12-04T15:00:00.000Z' })
    expect(calls.find((c) => c.op === 'is')?.args).toEqual(['read_at', null])
  })

  it('writes one reply per feedback, trimmed', async () => {
    const { db, calls } = fakeDb({})
    await supabaseReportsRepository(db, now).reply('f1', '  Sim, pode.  ')
    expect(calls.find((c) => c.op === 'update')?.args[0]).toEqual({ reply: 'Sim, pode.', replied_at: '2026-12-04T15:00:00.000Z' })
    expect(calls.find((c) => c.op === 'eq')?.args).toEqual(['id', 'f1'])
  })

  it('confirms a measurement, or corrects and confirms it', async () => {
    const { db, calls } = fakeDb({})
    const repo = supabaseReportsRepository(db, now)
    await repo.confirm('m1')
    await repo.correct('m1', 79.1)
    const updates = calls.filter((c) => c.op === 'update').map((c) => c.args[0])
    expect(updates).toEqual([
      { status: 'confirmed', confirmed_at: '2026-12-04T15:00:00.000Z' },
      { value: 79.1, status: 'confirmed', confirmed_at: '2026-12-04T15:00:00.000Z' },
    ])
  })

  it('marks a data request handled only once', async () => {
    const { db, calls } = fakeDb({})
    await supabaseReportsRepository(db, now).markRequestHandled('r1')
    expect(calls.find((c) => c.op === 'update')).toEqual({ table: 'data_requests', op: 'update', args: [{ handled_at: '2026-12-04T15:00:00.000Z' }] })
    expect(calls.find((c) => c.op === 'is')?.args).toEqual(['handled_at', null])
  })

  it('says the session ended when access is refused', async () => {
    const { db } = fakeDb({ feedback: { error: { code: '42501' } } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(supabaseReportsRepository(db, now).reply('f1', 'Olá')).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
  })
})
