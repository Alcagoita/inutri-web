import {
  isOptional,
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

/** Highest value accepted per 100 g: no food has more than 100 g of anything, pure fat is about 900 kcal,
 * and the richest foods in the INSA table have about 2 g of calcium. */
export const MAX_PER_100G: Record<keyof Nutrients, number> = {
  kcal: 1000,
  protein_g: 100,
  carbs_g: 100,
  sugars_g: 100,
  fat_g: 100,
  saturated_fat_g: 100,
  fibre_g: 100,
  calcium_mg: 5000,
}

export const NUTRIENT_LABEL: Record<keyof Nutrients, string> = {
  kcal: 'Energia (kcal)',
  protein_g: 'Proteína (g)',
  carbs_g: 'Hidratos (g)',
  sugars_g: 'dos quais açúcares (g)',
  fat_g: 'Gordura (g)',
  saturated_fat_g: 'da qual saturada (g)',
  fibre_g: 'Fibra (g)',
  calcium_mg: 'Cálcio (mg)',
}

/** What the form holds: text as typed. */
export type FoodForm = { name: string; section: Section; supermarkets: Supermarket[] } & Record<keyof Nutrients, string>

export type FormErrors = Partial<Record<'name' | keyof Nutrients, string>>

export function emptyForm(): FoodForm {
  const values = Object.fromEntries(NUTRIENTS.map((k) => [k, ''])) as Record<keyof Nutrients, string>
  return { name: '', section: 'outros', supermarkets: [], ...values }
}

export function formFromFood(food: Food): FoodForm {
  const text = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
  const values = Object.fromEntries(NUTRIENTS.map((k) => [k, text(food[k])])) as Record<keyof Nutrients, string>
  return { name: food.name, section: food.section, supermarkets: [...food.supermarkets], ...values }
}

/**
 * Checks the form. Energy is required; empty protein, carbs, fat or fibre count as 0;
 * empty sugars, saturated fat or calcium stay unknown. Sugars cannot exceed carbs, nor saturated fat exceed fat.
 */
export function validateForm(form: FoodForm): { draft: FoodDraft; errors: null } | { draft: null; errors: FormErrors } {
  const errors: FormErrors = {}
  const name = form.name.trim().replace(/\s+/g, ' ')
  if (name === '') errors.name = 'Escreva o nome do alimento.'
  else if (name.length > 200) errors.name = 'O nome tem no máximo 200 caracteres.'

  const values = {} as Record<keyof Nutrients, number | null>
  for (const key of NUTRIENTS) {
    const raw = form[key].trim()
    if (raw === '' && key !== 'kcal') {
      values[key] = isOptional(key) ? null : 0
      continue
    }
    const n = toNumber(raw)
    if (raw === '') errors[key] = 'Escreva a energia por 100 g.'
    else if (n === null) errors[key] = 'Escreva um número, por exemplo 12,5.'
    else if (n < 0) errors[key] = 'Não pode ser negativo.'
    else if (n > MAX_PER_100G[key]) errors[key] = `No máximo ${MAX_PER_100G[key]} por 100 g.`
    else values[key] = Math.round(n * 100) / 100
  }
  const more = (part: number | null, whole: number | null) => part !== null && whole !== null && part > whole
  if (!errors.sugars_g && !errors.carbs_g && more(values.sugars_g, values.carbs_g)) {
    errors.sugars_g = 'Os açúcares fazem parte dos hidratos: não podem ser mais.'
  }
  if (!errors.saturated_fat_g && !errors.fat_g && more(values.saturated_fat_g, values.fat_g)) {
    errors.saturated_fat_g = 'A saturada faz parte da gordura: não pode ser mais.'
  }

  if (Object.keys(errors).length > 0) return { draft: null, errors }
  return { draft: { name, section: form.section, ...(values as Nutrients) }, errors: null }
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
