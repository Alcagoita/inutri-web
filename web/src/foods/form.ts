import {
  NUTRIENTS,
  SUPERMARKETS,
  SUPERMARKET_LABEL,
  toNumber,
  type Food,
  type FoodDraft,
  type Nutrients,
  type Section,
  type Source,
  type Supermarket,
} from './model'

/** Highest value accepted per 100 g: no food has more than 100 g of anything, and pure fat is about 900 kcal. */
export const MAX_PER_100G: Record<keyof Nutrients, number> = {
  kcal: 1000,
  protein_g: 100,
  carbs_g: 100,
  fat_g: 100,
  fibre_g: 100,
}

export const NUTRIENT_LABEL: Record<keyof Nutrients, string> = {
  kcal: 'Energia (kcal)',
  protein_g: 'Proteína (g)',
  carbs_g: 'Hidratos (g)',
  fat_g: 'Gordura (g)',
  fibre_g: 'Fibra (g)',
}

/** What the form holds: text as typed. */
export interface FoodForm {
  name: string
  section: Section
  kcal: string
  protein_g: string
  carbs_g: string
  fat_g: string
  fibre_g: string
  supermarkets: Supermarket[]
}

export type FormErrors = Partial<Record<'name' | keyof Nutrients, string>>

export function emptyForm(): FoodForm {
  return { name: '', section: 'outros', kcal: '', protein_g: '', carbs_g: '', fat_g: '', fibre_g: '', supermarkets: [] }
}

export function formFromFood(food: Food): FoodForm {
  const text = (n: number) => String(n).replace('.', ',')
  return {
    name: food.name,
    section: food.section,
    kcal: text(food.kcal),
    protein_g: text(food.protein_g),
    carbs_g: text(food.carbs_g),
    fat_g: text(food.fat_g),
    fibre_g: text(food.fibre_g),
    supermarkets: [...food.supermarkets],
  }
}

/** Checks the form. Energy is required; empty protein, carbs, fat or fibre count as 0. */
export function validateForm(form: FoodForm): { draft: FoodDraft; errors: null } | { draft: null; errors: FormErrors } {
  const errors: FormErrors = {}
  const name = form.name.trim().replace(/\s+/g, ' ')
  if (name === '') errors.name = 'Escreva o nome do alimento.'
  else if (name.length > 200) errors.name = 'O nome tem no máximo 200 caracteres.'

  const values = {} as Nutrients
  for (const key of NUTRIENTS) {
    const raw = form[key].trim()
    if (raw === '' && key !== 'kcal') {
      values[key] = 0
      continue
    }
    const n = toNumber(raw)
    if (raw === '') errors[key] = 'Escreva a energia por 100 g.'
    else if (n === null) errors[key] = 'Escreva um número, por exemplo 12,5.'
    else if (n < 0) errors[key] = 'Não pode ser negativo.'
    else if (n > MAX_PER_100G[key]) errors[key] = `No máximo ${MAX_PER_100G[key]} por 100 g.`
    else values[key] = Math.round(n * 100) / 100
  }

  if (Object.keys(errors).length > 0) return { draft: null, errors }
  return { draft: { name, section: form.section, ...values }, errors: null }
}

/** Editing an INSA food makes it "edited" (docs/modelo-de-dados.md); other sources keep theirs. */
export function sourceAfterEdit(food: Pick<Food, 'source'> & FoodDraft, draft: FoodDraft): Source {
  if (food.source !== 'insa') return food.source
  const changed =
    food.name !== draft.name || food.section !== draft.section || NUTRIENTS.some((k) => food[k] !== draft[k])
  return changed ? 'edited' : 'insa'
}

/** "Todos", "—", or the names in the fixed order. */
export function supermarketsLabel(list: readonly Supermarket[]): string {
  if (list.length === 0) return '—'
  if (SUPERMARKETS.every((s) => list.includes(s))) return 'Todos'
  return SUPERMARKETS.filter((s) => list.includes(s))
    .map((s) => SUPERMARKET_LABEL[s])
    .join(', ')
}
