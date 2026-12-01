import { readFileSync } from 'node:fs'
import { INSA_SOURCE, INSA_TABLE, parseInsaWorkbook, sectionForInsa, type Sheet } from './insa'
import { parseOwnTable } from './ownTable'

// A small sheet shaped like the INSA file (two title rows, then foods). Values are made up.
const HEADER = [
  'Cod',
  'Nome do alimento',
  'Nível 1',
  'Nível 2',
  'Nível 3',
  'Energia\r\n[kcal]',
  'Energia\r\n[kJ]',
  'Lípidos\r\n[g]',
  'Hidratos de carbono \r\n[g]',
  'Fibra  \r\n[g]',
  'Proteínas \r\n[g]',
]
function insaSheet(rows: unknown[][], name = 'INSA - BDCA_v 7.1 - 2026'): Sheet[] {
  return [
    { sheet: name, data: [[null, null, 'Grupo e subgrupos'], HEADER, ...rows] },
    { sheet: 'Informação adicional', data: [['Fonte…']] },
  ]
}
const fruit = ['624', 'Fruta de teste', 'Frutos e produtos derivados de frutos', 'Fruta utilizada como fruta', '', 176, 726, 17.4, 2.3, 3, 1.1]

describe('INSA table', () => {
  it('names the version in the source line', () => {
    expect(INSA_SOURCE).toBe(
      'Fonte: Base de Dados da Composição de Alimentos. Instituto Nacional de Saúde Doutor Ricardo Jorge, I. P.- INSA. v 7.1 - 2026',
    )
    expect(INSA_TABLE.version).toBe('7.1')
  })

  it('reads foods with their INSA code, section and values per 100 g', () => {
    const result = parseInsaWorkbook(insaSheet([fruit, [1900000066, 'Raiz de teste', 'Leguminosas, frutos de casca rija, sementes oleaginosas e especiarias', 'Especiarias', '', 100, 422, 0.6, 15.8, 6.1, 4.8]]))
    expect(result).toEqual({
      ok: true,
      version: '7.1',
      skipped: [],
      foods: [
        { insa_code: '624', name: 'Fruta de teste', section: 'fruta', kcal: 176, protein_g: 1.1, carbs_g: 2.3, fat_g: 17.4, fibre_g: 3 },
        { insa_code: '1900000066', name: 'Raiz de teste', section: 'outros', kcal: 100, protein_g: 4.8, carbs_g: 15.8, fat_g: 0.6, fibre_g: 6.1 },
      ],
    })
  })

  it('refuses another version of the table', () => {
    const result = parseInsaWorkbook(insaSheet([fruit], 'INSA - TCA_v 7.0 - 2025'))
    expect(result).toEqual({
      ok: false,
      error: 'Este ficheiro é a versão 7.0 da tabela do INSA; o website está preparado para a versão 7.1.',
    })
  })

  it('refuses a file without the INSA columns', () => {
    expect(parseInsaWorkbook([{ sheet: 'Folha1', data: [['Nome', 'kcal']] }]).ok).toBe(false)
    const noFibre = insaSheet([fruit])
    noFibre[0].data[1] = HEADER.filter((h) => !h.startsWith('Fibra'))
    expect(parseInsaWorkbook(noFibre)).toEqual({
      ok: false,
      error: 'O ficheiro não tem as colunas esperadas da tabela do INSA (fibre_g).',
    })
  })

  it('skips rows without code, with a repeated code or with missing values, and says which', () => {
    const result = parseInsaWorkbook(insaSheet([fruit, ['', 'Sem código'], fruit, ['625', 'Sem valores', 'Frutos', '', '', null, 1, 1, 1, 1, 1], []]))
    expect(result.ok && result.foods.map((f) => f.insa_code)).toEqual(['624'])
    expect(result.ok && result.skipped).toEqual([
      'Linha 4: sem código ou sem nome.',
      'Linha 5: código 624 repetido.',
      'Linha 6 (Sem valores): valores em falta ou inválidos.',
    ])
  })
})

describe('sectionForInsa', () => {
  it.each([
    ['Frutos e produtos derivados de frutos', 'Produtos de frutos processados', 'fruta'],
    ['Produtos hortícolas e derivados', 'Hortícolas folhosos', 'legumes'],
    ['Raízes amiláceas ou tubérculos e seus produtos, plantas sacarinas', 'Raízes e tubérculos amiláceos', 'legumes'],
    ['Cereais e produtos à base de cereais', 'Pão e produtos similares', 'cereais'],
    ['Produtos alimentares para a população jovem', 'Alimentos à base de cereais', 'cereais'],
    ['Leite e produtos lácteos', 'Queijo', 'laticinios'],
    ['Carne e produtos cárneos', 'Enchidos', 'carne_peixe_ovos'],
    ['Peixes, mariscos, anfíbios, répteis e invertebrados', 'Moluscos', 'carne_peixe_ovos'],
    ['Ovos e ovoprodutos', 'Ovos não processados', 'carne_peixe_ovos'],
    ['Anfíbios, répteis, e invertebrados terrestres', 'Invertebrados terrestres', 'carne_peixe_ovos'],
    ['Leguminosas, frutos de casca rija, sementes oleaginosas e especiarias', 'Leguminosas', 'leguminosas'],
    ['Leguminosas, frutos de casca rija, sementes oleaginosas e especiarias', 'Frutos de casca rija, sementes oleaginosas e frutos oleaginosos', 'gorduras'],
    ['Leguminosas, nozes, oleaginosas e especiarias.', 'Especiarias', 'outros'],
    ['Óleos e gorduras de origem animal e vegetal e seus derivados', 'Emulsões de gordura e gorduras misturadas', 'gorduras'],
    ['Bebidas alcoólicas', 'Vinho e bebidas similares', 'bebidas'],
    ['Café, cacau, chá e tisanas', 'Bebidas quentes e similares', 'bebidas'],
    ['Sumos e néctares de frutos e produtos hortícolas (incluindo concentrados)', 'Sumos e néctares', 'bebidas'],
    ['Água e bebidas à base de água', 'Água potável', 'bebidas'],
    ['Pratos compostos', 'Sopas e saladas', 'outros'],
    ['Temperos, molhos e condimentos', 'Temperos', 'outros'],
    ['Um grupo novo', '', 'outros'],
  ])('%s / %s → %s', (level1, level2, section) => {
    expect(sectionForInsa(level1, level2)).toBe(section)
  })
})

describe('own table', () => {
  const sheet = (data: unknown[][]): Sheet[] => [{ sheet: 'Folha1', data }]
  const header = ['Nome', 'Energia (kcal)', 'Proteína', 'Hidratos', 'Gordura', 'Fibra', 'Secção']

  it('reads foods with values per 100 g and the section by name', () => {
    const result = parseOwnTable(
      sheet([['Os meus alimentos'], header, ['Granola caseira', 450, '10,5', 60, 18, 7, 'Cereais'], ['Kefir', 60, 3.5, 4, 3, null, 'laticínios'], ['Bolo', 300, 5, 40, 12, 1, 'Doces']]),
      [],
    )
    expect(result).toEqual({
      ok: true,
      skipped: [],
      foods: [
        { name: 'Granola caseira', section: 'cereais', kcal: 450, protein_g: 10.5, carbs_g: 60, fat_g: 18, fibre_g: 7 },
        { name: 'Kefir', section: 'laticinios', kcal: 60, protein_g: 3.5, carbs_g: 4, fat_g: 3, fibre_g: 0 },
        { name: 'Bolo', section: 'outros', kcal: 300, protein_g: 5, carbs_g: 40, fat_g: 12, fibre_g: 1 },
      ],
    })
  })

  it('accepts other column titles and works without section and fibre', () => {
    const result = parseOwnTable(sheet([['Alimento', 'kcal', 'Proteínas (g)', 'Hidratos de carbono', 'Lípidos'], ['Tofu', 120, 12, 2, 7]]), [])
    expect(result.ok && result.foods).toEqual([{ name: 'Tofu', section: 'outros', kcal: 120, protein_g: 12, carbs_g: 2, fat_g: 7, fibre_g: 0 }])
  })

  it('says which columns are missing', () => {
    const result = parseOwnTable(sheet([['Nome', 'kcal', 'Proteína']]), [])
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Faltam colunas: Hidratos \(g\), Gordura \(g\)\./)
    expect(parseOwnTable(sheet([['a', 'b']]), []).ok).toBe(false)
  })

  it('skips invalid rows and names already in the base or repeated', () => {
    const result = parseOwnTable(
      sheet([header, ['Maçã', 52, 0.3, 12, 0.2, 2.4], ['Tofu', 'muito', 12, 2, 7], ['Kefir', 60, 3.5, 4, 3], ['kefir', 61, 3.5, 4, 3], [null, null]]),
      ['MACA'],
    )
    expect(result.ok && result.foods.map((f) => f.name)).toEqual(['Kefir'])
    expect(result.ok && result.skipped).toEqual([
      'Linha 2 (Maçã): já existe na base.',
      'Linha 3 (Tofu): Escreva um número, por exemplo 12,5.',
      'Linha 5 (kefir): já existe na base.',
    ])
  })
})

// The real INSA file is not in the repository (it is downloaded from the INSA). To check it:
// INSA_XLSX=/path/to/file.xlsx npm test
const realFile = process.env.INSA_XLSX
describe.runIf(!!realFile)('the real INSA file', () => {
  it('imports every food', async () => {
    const { default: readXlsxFile } = await import('read-excel-file/node')
    const sheets = (await readXlsxFile(readFileSync(realFile!))) as Sheet[]
    const result = parseInsaWorkbook(sheets)
    if (!result.ok) throw new Error(result.error)
    expect(result.version).toBe(INSA_TABLE.version)
    expect(result.skipped).toEqual([])
    expect(result.foods).toHaveLength(1376)
    const sections = new Set(result.foods.map((f) => f.section))
    expect(sections.size).toBe(9)
  })
})
