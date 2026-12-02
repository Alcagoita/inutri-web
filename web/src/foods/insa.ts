import { isOptional, normalize, NUTRIENTS, toNumber, type InsaFood, type Nutrients, type Section } from './model'

/**
 * The INSA table the website imports: the one place that names its version (INU-9).
 * Change it here when a new version is imported; the source line follows.
 */
export const INSA_TABLE = { version: '7.1', year: 2026 } as const

/** The source line the INSA file asks for, shown wherever its data appears. */
export const INSA_SOURCE = `Fonte: Base de Dados da Composição de Alimentos. Instituto Nacional de Saúde Doutor Ricardo Jorge, I. P.- INSA. v ${INSA_TABLE.version} - ${INSA_TABLE.year}`

/** A worksheet as read from the Excel file. */
export interface Sheet {
  sheet: string
  data: unknown[][]
}

// INSA groups (FoodEx2 level 1, then level 2) → our sections. Matched on the start of the
// normalized name, so small spelling changes between versions still land in the right place.
// Inside "Leguminosas, frutos de casca rija, sementes oleaginosas e especiarias", level 2 decides.
const LEGUMINOSAS_LEVEL2: [string, Section][] = [
  ['frutos de casca rija', 'gorduras'],
  ['especiarias', 'outros'],
]
const LEVEL1_SECTION: [string, Section][] = [
  ['frutos e produtos derivados', 'fruta'],
  ['produtos horticolas', 'legumes'],
  ['raizes amilaceas', 'legumes'],
  ['cereais', 'cereais'],
  ['produtos alimentares para a populacao jovem', 'cereais'],
  ['leite', 'laticinios'],
  ['carne', 'carne_peixe_ovos'],
  ['peixes', 'carne_peixe_ovos'],
  ['ovos', 'carne_peixe_ovos'],
  ['anfibios', 'carne_peixe_ovos'],
  ['leguminosas', 'leguminosas'],
  ['oleos e gorduras', 'gorduras'],
  ['bebidas alcoolicas', 'bebidas'],
  ['cafe, cacau, cha', 'bebidas'],
  ['sumos e nectares', 'bebidas'],
  ['agua e bebidas', 'bebidas'],
]

/** Our section for an INSA food, from its group names. Unknown groups go to "outros". */
export function sectionForInsa(level1: string, level2: string): Section {
  const l1 = normalize(level1)
  const l2 = normalize(level2)
  if (l1.startsWith('leguminosas')) {
    for (const [prefix, section] of LEGUMINOSAS_LEVEL2) if (l2.startsWith(prefix)) return section
  }
  for (const [prefix, section] of LEVEL1_SECTION) if (l1.startsWith(prefix)) return section
  return 'outros'
}

const COLUMNS = {
  code: (t: string) => t === 'cod',
  name: (t: string) => t === 'nome do alimento',
  level1: (t: string) => t === 'nivel 1',
  level2: (t: string) => t === 'nivel 2',
  kcal: (t: string) => t.startsWith('energia') && t.includes('[kcal]'),
  fat_g: (t: string) => t.startsWith('lipidos'),
  saturated_fat_g: (t: string) => t.startsWith('acidos gordos saturados'),
  carbs_g: (t: string) => t.startsWith('hidratos de carbono'),
  sugars_g: (t: string) => t.startsWith('acucares'),
  fibre_g: (t: string) => t.startsWith('fibra'),
  protein_g: (t: string) => t.startsWith('proteinas'),
  calcium_mg: (t: string) => t.startsWith('calcio') && t.includes('[mg]'),
} as const
type Column = keyof typeof COLUMNS

export type InsaParseResult =
  | { ok: true; version: string; foods: InsaFood[]; skipped: string[] }
  | { ok: false; error: string }

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())

/** Reads the INSA Excel file (all its sheets) into foods ready to import. Refuses a version other than INSA_TABLE. */
export function parseInsaWorkbook(sheets: Sheet[]): InsaParseResult {
  for (const sheet of sheets) {
    const headerRow = sheet.data.findIndex((row) => row.some((c) => normalize(text(c)) === 'nome do alimento'))
    if (headerRow < 0) continue

    const titles = sheet.data[headerRow].map((c) => normalize(text(c)))
    const col = {} as Record<Column, number>
    const missing: string[] = []
    for (const key of Object.keys(COLUMNS) as Column[]) {
      col[key] = titles.findIndex(COLUMNS[key])
      if (col[key] < 0) missing.push(key)
    }
    if (missing.length > 0) {
      return { ok: false, error: `O ficheiro não tem as colunas esperadas da tabela do INSA (${missing.join(', ')}).` }
    }

    const version = /v\s*(\d+(?:\.\d+)*)/i.exec(sheet.sheet)?.[1]
    if (version !== INSA_TABLE.version) {
      return {
        ok: false,
        error: `Este ficheiro é a versão ${version ?? 'desconhecida'} da tabela do INSA; o website está preparado para a versão ${INSA_TABLE.version}.`,
      }
    }

    const foods: InsaFood[] = []
    const skipped: string[] = []
    const seen = new Set<string>()
    sheet.data.slice(headerRow + 1).forEach((row, i) => {
      const line = headerRow + i + 2
      const code = text(row[col.code])
      const name = text(row[col.name]).replace(/\s+/g, ' ')
      if (code === '' && name === '') return
      if (code === '' || name === '') return skipped.push(`Linha ${line}: sem código ou sem nome.`)
      if (seen.has(code)) return skipped.push(`Linha ${line}: código ${code} repetido.`)
      // Sugars, saturated fat and calcium may be empty in the INSA table: they stay unknown, not 0.
      const values = {} as Record<keyof Nutrients, number | null>
      let invalid = false
      for (const key of NUTRIENTS) {
        const n = toNumber(row[col[key]])
        if ((n === null && !isOptional(key)) || (n !== null && n < 0)) invalid = true
        values[key] = n === null ? null : Math.round(n * 100) / 100
      }
      if (invalid) return skipped.push(`Linha ${line} (${name}): valores em falta ou inválidos.`)
      seen.add(code)
      foods.push({
        insa_code: code,
        name,
        section: sectionForInsa(text(row[col.level1]), text(row[col.level2])),
        ...(values as Nutrients),
      })
    })
    return { ok: true, version, foods, skipped }
  }
  return { ok: false, error: 'Não encontrámos a tabela do INSA neste ficheiro (falta a coluna "Nome do alimento").' }
}
