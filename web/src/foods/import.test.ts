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
  'Ácidos gordos saturados\r\n[g]',
  'Ácidos gordos monoinsaturados \r\n[g]',
  'Hidratos de carbono \r\n[g]',
  'Açúcares \r\n[g]',
  'Fibra  \r\n[g]',
  'Proteínas \r\n[g]',
  'Cálcio \r\n[mg]',
]
function insaSheet(rows: unknown[][], name = 'INSA - BDCA_v 7.1 - 2026'): Sheet[] {
  return [
    { sheet: name, data: [[null, null, 'Grupo e subgrupos'], HEADER, ...rows] },
    { sheet: 'Informação adicional', data: [['Fonte…']] },
  ]
}
//            code   name              level 1                                  level 2                       l3  kcal kJ   fat   sat  mono carbs sugar fibre prot  Ca
const fruit = ['624', 'Fruta de teste', 'Frutos e produtos derivados de frutos', 'Fruta utilizada como fruta', '', 176, 726, 17.4, 4.2, 10, 2.3, 2.3, 3, 1.1, 12]

describe('INSA table', () => {
  it('names the version in the source line', () => {
    expect(INSA_SOURCE).toBe(
      'Fonte: Base de Dados da Composição de Alimentos. Instituto Nacional de Saúde Doutor Ricardo Jorge, I. P.- INSA. v 7.1 - 2026',
    )
    expect(INSA_TABLE.version).toBe('7.1')
  })

  it('reads foods with their INSA code, section and values per 100 g; empty calcium stays unknown', () => {
    const spice = [1900000066, 'Raiz de teste', 'Leguminosas, frutos de casca rija, sementes oleaginosas e especiarias', 'Especiarias', '', 100, 422, 0.6, 0.2, 0.2, 15.8, 15.8, 6.1, 4.8, null]
    const result = parseInsaWorkbook(insaSheet([fruit, spice]))
    expect(result).toEqual({
      ok: true,
      version: '7.1',
      skipped: [],
      foods: [
        { insa_code: '624', name: 'Fruta de teste', section: 'fruta', kcal: 176, protein_g: 1.1, carbs_g: 2.3, sugars_g: 2.3, fat_g: 17.4, saturated_fat_g: 4.2, fibre_g: 3, calcium_mg: 12 },
        { insa_code: '1900000066', name: 'Raiz de teste', section: 'outros', kcal: 100, protein_g: 4.8, carbs_g: 15.8, sugars_g: 15.8, fat_g: 0.6, saturated_fat_g: 0.2, fibre_g: 6.1, calcium_mg: null },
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
    const noCalcium = insaSheet([fruit])
    noCalcium[0].data[1] = HEADER.filter((h) => !h.startsWith('Cálcio'))
    expect(parseInsaWorkbook(noCalcium)).toEqual({
      ok: false,
      error: 'O ficheiro não tem as colunas esperadas da tabela do INSA (calcium_mg).',
    })
  })

  it('skips rows without code, with a repeated code, with missing main values or negative values, and says which', () => {
    const noKcal = ['625', 'Sem energia', 'Frutos', '', '', null, 1, 1, 1, 1, 1, 1, 1, 1, 1]
    const negative = ['626', 'Negativo', 'Frutos', '', '', 10, 1, 1, 1, 1, 1, -1, 1, 1, 1]
    const result = parseInsaWorkbook(insaSheet([fruit, ['', 'Sem código'], fruit, noKcal, negative, []]))
    expect(result.ok && result.foods.map((f) => f.insa_code)).toEqual(['624'])
    expect(result.ok && result.skipped).toEqual([
      'Linha 4: sem código ou sem nome.',
      'Linha 5: código 624 repetido.',
      'Linha 6 (Sem energia): valores em falta ou inválidos.',
      'Linha 7 (Negativo): valores em falta ou inválidos.',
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
  const header = ['Nome', 'Energia (kcal)', 'Proteína', 'Hidratos', 'dos quais açúcares', 'Gordura', 'da qual saturada', 'Fibra', 'Cálcio (mg)', 'Secção']
  const empty = { sugars_g: null, saturated_fat_g: null, calcium_mg: null }

  it('reads foods with values per 100 g and the section by name', () => {
    const result = parseOwnTable(
      sheet([
        ['Os meus alimentos'],
        header,
        ['Granola caseira', 450, '10,5', 60, 20, 18, 3, 7, 50, 'Cereais'],
        ['Kefir', 60, 3.5, 4, 4, 3, 2, null, 120, 'laticínios'],
        ['Bolo', 300, 5, 40, null, 12, null, 1, null, 'Doces'],
      ]),
      [],
    )
    expect(result).toEqual({
      ok: true,
      skipped: [],
      foods: [
        { name: 'Granola caseira', section: 'cereais', kcal: 450, protein_g: 10.5, carbs_g: 60, sugars_g: 20, fat_g: 18, saturated_fat_g: 3, fibre_g: 7, calcium_mg: 50 },
        { name: 'Kefir', section: 'laticinios', kcal: 60, protein_g: 3.5, carbs_g: 4, sugars_g: 4, fat_g: 3, saturated_fat_g: 2, fibre_g: 0, calcium_mg: 120 },
        { name: 'Bolo', section: 'outros', kcal: 300, protein_g: 5, carbs_g: 40, fat_g: 12, fibre_g: 1, ...empty },
      ],
    })
  })

  it('accepts other column titles and works with only the main columns', () => {
    const result = parseOwnTable(sheet([['Alimento', 'kcal', 'Proteínas (g)', 'Hidratos de carbono', 'Lípidos'], ['Tofu', 120, 12, 2, 7]]), [])
    expect(result.ok && result.foods).toEqual([{ name: 'Tofu', section: 'outros', kcal: 120, protein_g: 12, carbs_g: 2, fat_g: 7, fibre_g: 0, ...empty }])
  })

  it('tells saturated fat from fat, and sugars from carbs, whatever the column order', () => {
    const result = parseOwnTable(
      sheet([['Nome', 'kcal', 'Gordura saturada', 'Gordura total', 'Hidratos de carbono dos quais açúcares', 'Hidratos de carbono', 'Proteína'], ['Queijo', 350, 17, 27, 0.5, 1, 25]]),
      [],
    )
    expect(result.ok && result.foods[0]).toMatchObject({ fat_g: 27, saturated_fat_g: 17, carbs_g: 1, sugars_g: 0.5 })
  })

  it('says which columns are missing', () => {
    const result = parseOwnTable(sheet([['Nome', 'kcal', 'Proteína']]), [])
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Faltam colunas: Hidratos \(g\), Gordura \(g\)\./)
    expect(parseOwnTable(sheet([['a', 'b']]), []).ok).toBe(false)
  })

  it('skips invalid rows and names already in the base or repeated', () => {
    const result = parseOwnTable(
      sheet([
        header,
        ['Maçã', 52, 0.3, 12, 10, 0.2, null, 2.4, 6],
        ['Tofu', 'muito', 12, 2, null, 7],
        ['Doce', 300, 1, 50, 60, 1],
        ['Kefir', 60, 3.5, 4, null, 3],
        ['kefir', 61, 3.5, 4, null, 3],
        [null, null],
      ]),
      ['MACA'],
    )
    expect(result.ok && result.foods.map((f) => f.name)).toEqual(['Kefir'])
    expect(result.ok && result.skipped).toEqual([
      'Linha 2 (Maçã): já existe na base.',
      'Linha 3 (Tofu): Escreva um número, por exemplo 12,5.',
      'Linha 4 (Doce): Os açúcares fazem parte dos hidratos: não podem ser mais.',
      'Linha 6 (kefir): já existe na base.',
    ])
  })
})

// The real INSA file is not in the repository (it is downloaded from the INSA). To check it:
// INSA_XLSX=/path/to/file.xlsx npm test
const realFile = process.env.INSA_XLSX
describe.runIf(!!realFile)('the real INSA file', () => {
  it('imports every food, with sugars and saturated fat, and calcium where the table has it', async () => {
    const { default: readXlsxFile } = await import('read-excel-file/node')
    const sheets = (await readXlsxFile(readFileSync(realFile!))) as Sheet[]
    const result = parseInsaWorkbook(sheets)
    if (!result.ok) throw new Error(result.error)
    expect(result.version).toBe(INSA_TABLE.version)
    expect(result.skipped).toEqual([])
    expect(result.foods).toHaveLength(1376)
    expect(new Set(result.foods.map((f) => f.section)).size).toBe(9)
    expect(result.foods.every((f) => f.sugars_g !== null && f.saturated_fat_g !== null)).toBe(true)
    expect(result.foods.filter((f) => f.calcium_mg !== null).length).toBeGreaterThan(1000)
  })
})
