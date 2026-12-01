import type { SupabaseClient } from '@supabase/supabase-js'
import { FoodsError, supabaseFoodsRepository, toFood } from './repository'
import type { InsaFood } from './model'

type Result = { data?: unknown; error: { code?: string; message: string } | null }

/** A stand-in for the Supabase client: records each call chain and answers from a queue. */
function fakeDb(answers: Result[]) {
  const calls: string[] = []
  function chain(table: string): unknown {
    const steps: string[] = [table]
    const proxy: object = new Proxy(
      {},
      {
        get(_, prop: string) {
          if (prop === 'then') {
            const answer = answers.shift() ?? { data: [], error: null }
            calls.push(steps.join('.'))
            return (resolve: (r: Result) => void) => resolve(answer)
          }
          return (...args: unknown[]) => {
            steps.push(`${prop}(${args.map((a) => JSON.stringify(a)).join(',')})`)
            return proxy
          }
        },
      },
    )
    return proxy
  }
  return { db: { from: chain } as unknown as SupabaseClient, calls }
}

const row = (id: string) => ({
  id,
  name: `Alimento ${id}`,
  section: 'fruta',
  source: 'insa',
  insa_code: id,
  kcal: '52.00',
  protein_g: 0.3,
  carbs_g: 12,
  fat_g: 0.2,
  fibre_g: 2.4,
  sugars_g: '10.40',
  saturated_fat_g: null,
  calcium_mg: 6,
  food_supermarkets: [{ supermarket: 'lidl' }],
})

describe('toFood', () => {
  it('turns numeric text into numbers and lists the supermarkets', () => {
    expect(toFood({ ...row('1'), food_supermarkets: null } as never)).toMatchObject({ kcal: 52, sugars_g: 10.4, saturated_fat_g: null, calcium_mg: 6, supermarkets: [] })
    expect(toFood(row('1') as never).supermarkets).toEqual(['lidl'])
  })
})

describe('supabaseFoodsRepository', () => {
  it('reads every food, 1000 at a time', async () => {
    const first = Array.from({ length: 1000 }, (_, i) => row(String(i)))
    const { db, calls } = fakeDb([{ data: first, error: null }, { data: [row('1000')], error: null }])
    const foods = await supabaseFoodsRepository(db).list()
    expect(foods).toHaveLength(1001)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toContain('range(0,999)')
    expect(calls[1]).toContain('range(1000,1999)')
  })

  it('asks the professional to sign in when the rules refuse', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db } = fakeDb([{ data: null, error: { code: '42501', message: 'permission denied' } }])
    await expect(supabaseFoodsRepository(db).list()).rejects.toThrow(
      new FoodsError('Entre como nutricionista para ver e alterar a base de alimentos.'),
    )
  })

  it('creates a food by hand as manual and saves its supermarkets', async () => {
    const { db, calls } = fakeDb([{ data: { id: 'new' }, error: null }, { error: null }, { error: null }])
    const draft = { name: 'Kefir', section: 'laticinios' as const, kcal: 60, protein_g: 3.5, carbs_g: 4, sugars_g: 4, fat_g: 3, saturated_fat_g: 2, fibre_g: 0, calcium_mg: null }
    await supabaseFoodsRepository(db).create(draft, ['lidl', 'auchan'])
    expect(calls[0]).toContain('"source":"manual"')
    expect(calls[0]).toContain('"calcium_mg":null')
    expect(calls[1]).toBe('food_supermarkets.delete().eq("food_id","new")')
    expect(calls[2]).toBe(
      'food_supermarkets.insert([{"food_id":"new","supermarket":"lidl"},{"food_id":"new","supermarket":"auchan"}])',
    )
  })

  it('updates a food with the source it is given and clears its supermarkets', async () => {
    const { db, calls } = fakeDb([{ error: null }, { error: null }])
    const draft = { name: 'Maçã', section: 'fruta' as const, kcal: 53, protein_g: 0, carbs_g: 12, sugars_g: null, fat_g: 0, saturated_fat_g: null, fibre_g: 2, calcium_mg: null }
    await supabaseFoodsRepository(db).update('f1', draft, 'edited', [])
    expect(calls[0]).toContain('"source":"edited"')
    expect(calls[0]).toContain('eq("id","f1")')
    expect(calls).toHaveLength(2)
  })

  it('imports INSA foods in batches of 500, matched on the INSA code', async () => {
    const { db, calls } = fakeDb([])
    const foods: InsaFood[] = Array.from({ length: 1376 }, (_, i) => ({
      insa_code: String(i),
      name: `A${i}`,
      section: 'outros',
      kcal: 1,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fibre_g: 0,
      sugars_g: null,
      saturated_fat_g: null,
      calcium_mg: null,
    }))
    await supabaseFoodsRepository(db).importInsa(foods)
    expect(calls).toHaveLength(3)
    expect(calls.every((c) => c.startsWith('foods.upsert(') && c.endsWith(',{"onConflict":"insa_code"})'))).toBe(true)
    expect(calls[0]).toContain('"source":"insa"')
  })
})
