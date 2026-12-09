import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseProfileRepository } from './repository'

// A small stand-in for the Supabase client: records calls, answers per operation. Made-up data only.
type Answer = { data?: unknown; error?: unknown }
function fakeDb(answer: (ops: string[]) => Answer) {
  const calls: { op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const ops: string[] = []
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'update', 'eq', 'limit']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ op: `${table}.${op}`, args })
          ops.push(op)
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) => {
        const a = answer(ops)
        resolve({ data: a.data ?? null, error: a.error ?? null })
      }
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const row = { id: 'pro1', name: 'Dra. Teste Exemplo', email: 'teste@example.com', license_number: null, phone: '912 000 000' }

describe('supabaseProfileRepository', () => {
  it('reads her own row', async () => {
    const { db } = fakeDb(() => ({ data: [row] }))
    expect(await supabaseProfileRepository(db).load()).toEqual({
      name: 'Dra. Teste Exemplo',
      email: 'teste@example.com',
      license_number: null,
      phone: '912 000 000',
    })
  })

  it('saves only the two contacts, on her own row', async () => {
    const { db, calls } = fakeDb((ops) => (ops.includes('update') ? {} : { data: [row] }))
    await supabaseProfileRepository(db).save({ license_number: '0000N', phone: null })
    expect(calls).toContainEqual({ op: 'professionals.update', args: [{ license_number: '0000N', phone: null }] })
    expect(calls).toContainEqual({ op: 'professionals.eq', args: ['id', 'pro1'] })
  })

  it('says the session ended when access is refused', async () => {
    const { db } = fakeDb((ops) => (ops.includes('update') ? { error: { code: '42501', message: 'x' } } : { data: [row] }))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(supabaseProfileRepository(db).save({ license_number: null, phone: null })).rejects.toThrow('A sessão terminou')
  })
})
