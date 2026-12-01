import type { SupabaseClient } from '@supabase/supabase-js'
import type { Food, FoodDraft, InsaFood, Source, Supermarket } from './model'

/** Everything the foods page reads and writes. */
export interface FoodsRepository {
  list(): Promise<Food[]>
  create(draft: FoodDraft, supermarkets: Supermarket[]): Promise<void>
  update(id: string, draft: FoodDraft, source: Source, supermarkets: Supermarket[]): Promise<void>
  /** Writes INSA foods as `insa`, matched on the INSA code. */
  importInsa(foods: InsaFood[]): Promise<void>
  /** Adds foods from the professional's own table as `manual`. */
  importOwn(foods: FoodDraft[]): Promise<void>
}

const PAGE = 1000 // Supabase returns at most 1000 rows per request.
const BATCH = 500

const COLUMNS = 'id, name, section, source, insa_code, kcal, protein_g, carbs_g, fat_g, fibre_g, food_supermarkets(supermarket)'

interface Row {
  id: string
  name: string
  section: Food['section']
  source: Source
  insa_code: string | null
  kcal: number | string
  protein_g: number | string
  carbs_g: number | string
  fat_g: number | string
  fibre_g: number | string
  food_supermarkets: { supermarket: Supermarket }[] | null
}

export function toFood(row: Row): Food {
  return {
    id: row.id,
    name: row.name,
    section: row.section,
    source: row.source,
    insa_code: row.insa_code,
    kcal: Number(row.kcal),
    protein_g: Number(row.protein_g),
    carbs_g: Number(row.carbs_g),
    fat_g: Number(row.fat_g),
    fibre_g: Number(row.fibre_g),
    supermarkets: (row.food_supermarkets ?? []).map((s) => s.supermarket),
  }
}

/** A message for the professional; the technical detail stays in the console. */
export class FoodsError extends Error {}

function fail(error: { code?: string; message: string }, doing: string): never {
  console.error(doing, error)
  if (error.code === '42501' || error.code === 'PGRST301') {
    throw new FoodsError('Entre como nutricionista para ver e alterar a base de alimentos.')
  }
  throw new FoodsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export function supabaseFoodsRepository(db: SupabaseClient): FoodsRepository {
  async function setSupermarkets(foodId: string, supermarkets: Supermarket[]) {
    const removed = await db.from('food_supermarkets').delete().eq('food_id', foodId)
    if (removed.error) fail(removed.error, 'guardar os supermercados')
    if (supermarkets.length === 0) return
    const added = await db
      .from('food_supermarkets')
      .insert(supermarkets.map((supermarket) => ({ food_id: foodId, supermarket })))
    if (added.error) fail(added.error, 'guardar os supermercados')
  }

  return {
    async list() {
      const foods: Food[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db.from('foods').select(COLUMNS).order('id').range(from, from + PAGE - 1)
        if (error) fail(error, 'carregar a base de alimentos')
        foods.push(...(data as unknown as Row[]).map(toFood))
        if (data.length < PAGE) return foods
      }
    },

    async create(draft, supermarkets) {
      const { data, error } = await db.from('foods').insert({ ...draft, source: 'manual' }).select('id').single()
      if (error) fail(error, 'guardar o alimento')
      await setSupermarkets(data.id as string, supermarkets)
    },

    async update(id, draft, source, supermarkets) {
      const { error } = await db.from('foods').update({ ...draft, source }).eq('id', id)
      if (error) fail(error, 'guardar o alimento')
      await setSupermarkets(id, supermarkets)
    },

    async importInsa(foods) {
      for (const batch of chunks(foods, BATCH)) {
        const { error } = await db
          .from('foods')
          .upsert(batch.map((f) => ({ ...f, source: 'insa' })), { onConflict: 'insa_code' })
        if (error) fail(error, 'importar a tabela do INSA')
      }
    },

    async importOwn(foods) {
      for (const batch of chunks(foods, BATCH)) {
        const { error } = await db.from('foods').insert(batch.map((f) => ({ ...f, source: 'manual' })))
        if (error) fail(error, 'importar a tabela')
      }
    },
  }
}
