import { normalize, type Food, type InsaFood, type Section, type Source } from './model'

export interface FoodFilter {
  query: string
  source: Source | 'all'
  section: Section | 'all'
}

/** Foods matching every word of the search (no accents or case needed), the origin and the section, by name. */
export function filterFoods(foods: readonly Food[], filter: FoodFilter): Food[] {
  const words = normalize(filter.query).split(' ').filter(Boolean)
  return foods
    .filter((f) => filter.source === 'all' || f.source === filter.source)
    .filter((f) => filter.section === 'all' || f.section === filter.section)
    .filter((f) => {
      if (words.length === 0) return true
      const name = normalize(f.name)
      return words.every((w) => name.includes(w))
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'))
}

export interface InsaImportPlan {
  /** New INSA foods and INSA foods not edited by the professional: written as `insa`. */
  write: InsaFood[]
  /** INSA foods the professional edited: left as they are. */
  keptEdited: number
}

/** What an INSA import writes: everything except foods the professional has edited. */
export function planInsaImport(
  foods: readonly InsaFood[],
  existing: readonly Pick<Food, 'insa_code' | 'source'>[],
): InsaImportPlan {
  const edited = new Set(existing.filter((f) => f.source === 'edited' && f.insa_code).map((f) => f.insa_code))
  const write = foods.filter((f) => !edited.has(f.insa_code))
  return { write, keptEdited: foods.length - write.length }
}
