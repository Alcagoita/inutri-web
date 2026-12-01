// Foods and supermarkets, as in docs/modelo-de-dados.md (inutri), "Foods and products".

export const SECTIONS = [
  'fruta',
  'legumes',
  'cereais',
  'laticinios',
  'carne_peixe_ovos',
  'leguminosas',
  'gorduras',
  'bebidas',
  'outros',
] as const
export type Section = (typeof SECTIONS)[number]

export const SECTION_LABEL: Record<Section, string> = {
  fruta: 'Fruta',
  legumes: 'Legumes',
  cereais: 'Cereais',
  laticinios: 'Laticínios',
  carne_peixe_ovos: 'Carne, peixe e ovos',
  leguminosas: 'Leguminosas',
  gorduras: 'Gorduras',
  bebidas: 'Bebidas',
  outros: 'Outros',
}

export const SOURCES = ['insa', 'edited', 'manual'] as const
export type Source = (typeof SOURCES)[number]

export const SOURCE_LABEL: Record<Source, string> = {
  insa: 'Tabela INSA',
  edited: 'Editado por si',
  manual: 'Adicionado à mão',
}

export const SUPERMARKETS = ['continente', 'pingo_doce', 'lidl', 'aldi', 'mercadona', 'intermarche'] as const
export type Supermarket = (typeof SUPERMARKETS)[number]

export const SUPERMARKET_LABEL: Record<Supermarket, string> = {
  continente: 'Continente',
  pingo_doce: 'Pingo Doce',
  lidl: 'Lidl',
  aldi: 'Aldi',
  mercadona: 'Mercadona',
  intermarche: 'Intermarché',
}

/** Values per 100 g. */
export interface Nutrients {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fibre_g: number
}

export const NUTRIENTS: readonly (keyof Nutrients)[] = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g']

export interface FoodDraft extends Nutrients {
  name: string
  section: Section
}

export interface Food extends FoodDraft {
  id: string
  source: Source
  insa_code: string | null
  supermarkets: Supermarket[]
}

/** An INSA food ready to import. */
export interface InsaFood extends FoodDraft {
  insa_code: string
}

/** Lower case, without accents or extra spaces: for search and for matching column titles. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** A number from a spreadsheet cell or a form field: accepts "1,5" and "1.5"; null when empty or not a number. */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/\s/g, '').replace(',', '.')
  if (text === '' || !/^-?\d*\.?\d+$/.test(text)) return null
  return Number(text)
}

/** "12,5" for 12.5: numbers as the professional writes them (pt-PT). */
export function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100).replace('.', ',')
}
