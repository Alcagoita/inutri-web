import { validateForm, NUTRIENT_LABEL } from './form'
import { normalize, NUTRIENTS, SECTIONS, SECTION_LABEL, type FoodDraft, type Nutrients, type Section } from './model'
import type { Sheet } from './insa'

// Column titles the professional may use (compared without accents or case).
const COLUMNS = {
  name: (t: string) => t.startsWith('nome') || t === 'alimento',
  kcal: (t: string) => t.includes('kcal') || (t.startsWith('energia') && !t.includes('kj')),
  protein_g: (t: string) => t.startsWith('prote'),
  carbs_g: (t: string) => (t.startsWith('hidratos') || t.startsWith('carboidratos')) && !t.includes('acucar'),
  sugars_g: (t: string) => t.includes('acucar'),
  fat_g: (t: string) => (t.startsWith('gordura') || t.startsWith('lipidos')) && !t.includes('saturad'),
  saturated_fat_g: (t: string) => t.includes('saturad'),
  fibre_g: (t: string) => t.startsWith('fibra'),
  calcium_mg: (t: string) => t.startsWith('calcio'),
  section: (t: string) => t.startsWith('seccao') || t.startsWith('secao'),
} as const
type Column = keyof typeof COLUMNS
const REQUIRED: Column[] = ['name', 'kcal', 'protein_g', 'carbs_g', 'fat_g']

export const OWN_TABLE_HELP =
  'Uma linha por alimento, com valores por 100 g. Colunas: Nome, Energia (kcal), Proteína, Hidratos, Gordura; Açúcares, Saturada, Fibra, Cálcio (mg) e Secção são opcionais.'

export type OwnTableResult =
  | { ok: true; foods: FoodDraft[]; skipped: string[] }
  | { ok: false; error: string }

const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())

function sectionFrom(value: string): Section {
  const t = normalize(value)
  return SECTIONS.find((s) => s === t.replace(/[ ,]+/g, '_') || normalize(SECTION_LABEL[s]) === t) ?? 'outros'
}

/**
 * Reads the professional's own Excel table into foods to add by hand (`manual`).
 * Skips rows with invalid values and names already in the base or repeated in the file.
 */
export function parseOwnTable(sheets: Sheet[], existingNames: Iterable<string>): OwnTableResult {
  const taken = new Set([...existingNames].map(normalize))
  for (const sheet of sheets) {
    const headerRow = sheet.data.findIndex((row) => {
      const titles = row.map((c) => normalize(cell(c)))
      return titles.some(COLUMNS.name) && titles.some(COLUMNS.kcal)
    })
    if (headerRow < 0) continue

    const titles = sheet.data[headerRow].map((c) => normalize(cell(c)))
    const col = {} as Record<Column, number>
    for (const key of Object.keys(COLUMNS) as Column[]) col[key] = titles.findIndex(COLUMNS[key])
    const missing = REQUIRED.filter((k) => col[k] < 0)
    if (missing.length > 0) {
      const names = missing.map((k) => (k === 'name' ? 'Nome' : NUTRIENT_LABEL[k as keyof Nutrients]))
      return { ok: false, error: `Faltam colunas: ${names.join(', ')}. ${OWN_TABLE_HELP}` }
    }

    const foods: FoodDraft[] = []
    const skipped: string[] = []
    sheet.data.slice(headerRow + 1).forEach((row, i) => {
      const line = headerRow + i + 2
      const value = (k: Column) => (col[k] < 0 ? '' : cell(row[col[k]]))
      if (row.every((c) => cell(c) === '')) return
      const checked = validateForm({
        name: value('name'),
        section: sectionFrom(value('section')),
        ...(Object.fromEntries(NUTRIENTS.map((k) => [k, value(k)])) as Record<keyof Nutrients, string>),
        supermarkets: [],
      })
      if (!checked.draft) {
        const label = value('name') || 'sem nome'
        return skipped.push(`Linha ${line} (${label}): ${Object.values(checked.errors).join(' ')}`)
      }
      const key = normalize(checked.draft.name)
      if (taken.has(key)) return skipped.push(`Linha ${line} (${checked.draft.name}): já existe na base.`)
      taken.add(key)
      foods.push(checked.draft)
    })
    return { ok: true, foods, skipped }
  }
  return { ok: false, error: `Não encontrámos as colunas Nome e Energia (kcal). ${OWN_TABLE_HELP}` }
}
