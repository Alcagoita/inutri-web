import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FoodsPage } from './FoodsPage'
import { INSA_SOURCE, type Sheet } from './insa'
import type { Food } from './model'
import type { FoodsRepository } from './repository'

// Made-up foods.
const foods: Food[] = [
  { id: '1', name: 'Maçã', section: 'fruta', source: 'insa', insa_code: '100', kcal: 52, protein_g: 0.3, carbs_g: 12, fat_g: 0.2, fibre_g: 2.4, sugars_g: 10.4, saturated_fat_g: null, calcium_mg: 6, supermarkets: [] },
  { id: '2', name: 'Kefir', section: 'laticinios', source: 'manual', insa_code: null, kcal: 60, protein_g: 3.5, carbs_g: 4, fat_g: 3, fibre_g: 0, sugars_g: 4, saturated_fat_g: 2, calcium_mg: 120, supermarkets: ['lidl'] },
  { id: '3', name: 'Arroz cozido', section: 'cereais', source: 'edited', insa_code: '101', kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, fibre_g: 0.4, sugars_g: 0.1, saturated_fat_g: 0.1, calcium_mg: null, supermarkets: [] },
]

function fakeRepository(): FoodsRepository {
  return {
    list: vi.fn().mockResolvedValue(foods),
    create: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(undefined),
    importInsa: vi.fn().mockResolvedValue(undefined),
    importOwn: vi.fn().mockResolvedValue(undefined),
  }
}

const rowNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('FoodsPage', () => {
  it('lists the foods by name, with the INSA source line', async () => {
    render(<FoodsPage repository={fakeRepository()} />)
    expect(await screen.findByRole('heading', { name: 'Alimentos (3)' })).toBeInTheDocument()
    expect(rowNames()).toEqual(['Arroz cozido', 'Kefir', 'Maçã'])
    expect(screen.getByText(INSA_SOURCE)).toBeInTheDocument()
    expect(screen.getByText('Adicionado à mão')).toBeInTheDocument()
  })

  it('searches and filters by origin and section', async () => {
    render(<FoodsPage repository={fakeRepository()} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })
    await userEvent.type(screen.getByLabelText('Procurar alimento'), 'maca')
    expect(rowNames()).toEqual(['Maçã'])
    await userEvent.clear(screen.getByLabelText('Procurar alimento'))
    await userEvent.click(screen.getByRole('button', { name: 'Editados por si' }))
    expect(rowNames()).toEqual(['Arroz cozido'])
    await userEvent.click(screen.getByRole('button', { name: 'Todos' }))
    await userEvent.selectOptions(screen.getByLabelText('Secção', { selector: '#food-section-filter' }), 'laticinios')
    expect(rowNames()).toEqual(['Kefir'])
  })

  it('adds a food by hand with its supermarkets', async () => {
    const repository = fakeRepository()
    render(<FoodsPage repository={repository} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })
    await userEvent.type(screen.getByLabelText('Nome'), 'Frutos vermelhos')
    await userEvent.selectOptions(screen.getByLabelText('Secção', { selector: '#food-section' }), 'fruta')
    await userEvent.type(screen.getByLabelText('Energia (kcal)'), '50')
    await userEvent.type(screen.getByLabelText('Hidratos (g)'), '10,5')
    await userEvent.type(screen.getByLabelText('dos quais açúcares (g)'), '7')
    await userEvent.click(screen.getByLabelText('Continente'))
    await userEvent.click(screen.getByLabelText('Auchan'))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() =>
      expect(repository.create).toHaveBeenCalledWith(
        { name: 'Frutos vermelhos', section: 'fruta', kcal: 50, protein_g: 0, carbs_g: 10.5, sugars_g: 7, fat_g: 0, saturated_fat_g: null, fibre_g: 0, calcium_mg: null },
        ['continente', 'auchan'],
      ),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('Adicionado: Frutos vermelhos.')
    expect(repository.list).toHaveBeenCalledTimes(2)
  })

  it('shows what is wrong instead of saving', async () => {
    const repository = fakeRepository()
    render(<FoodsPage repository={repository} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    expect(screen.getByText('Escreva o nome do alimento.')).toBeInTheDocument()
    expect(screen.getByLabelText('Energia (kcal)')).toHaveAttribute('aria-invalid', 'true')
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('editing the values of an INSA food makes it "edited"; marking supermarkets alone does not', async () => {
    const repository = fakeRepository()
    render(<FoodsPage repository={repository} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })

    await userEvent.click(screen.getByRole('button', { name: 'Editar Maçã' }))
    expect(screen.getByRole('heading', { name: 'Editar Maçã' })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Lidl'))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() => expect(repository.update).toHaveBeenCalledWith('1', expect.objectContaining({ kcal: 52 }), 'insa', ['lidl']))

    await userEvent.click(screen.getByRole('button', { name: 'Editar Maçã' }))
    await userEvent.clear(screen.getByLabelText('Energia (kcal)'))
    await userEvent.type(screen.getByLabelText('Energia (kcal)'), '54')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar alimento' }))
    await waitFor(() => expect(repository.update).toHaveBeenLastCalledWith('1', expect.objectContaining({ kcal: 54 }), 'edited', []))
  })

  it('imports the INSA table and keeps the foods the professional edited', async () => {
    const repository = fakeRepository()
    const sheets: Sheet[] = [
      {
        sheet: 'INSA - BDCA_v 7.1 - 2026',
        data: [
          ['Cod', 'Nome do alimento', 'Nível 1', 'Nível 2', 'Energia [kcal]', 'Lípidos [g]', 'Ácidos gordos saturados [g]', 'Hidratos de carbono [g]', 'Açúcares [g]', 'Fibra [g]', 'Proteínas [g]', 'Cálcio [mg]'],
          ['100', 'Maçã', 'Frutos e produtos derivados de frutos', '', 53, 0.2, 0, 12, 10.4, 2.4, 0.3, 6],
          ['101', 'Arroz cozido', 'Cereais e produtos à base de cereais', '', 131, 0.3, 0.1, 28, 0.1, 0.4, 2.7, null],
          ['102', 'Pera', 'Frutos e produtos derivados de frutos', '', 50, 0.1, 0, 11, 9, 2.2, 0.4, 8],
        ],
      },
    ]
    render(<FoodsPage repository={repository} readWorkbook={() => Promise.resolve(sheets)} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })
    await userEvent.upload(screen.getByLabelText('Importar tabela do INSA'), new File(['x'], 'insa.xlsx'))
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Tabela do INSA v7.1: 2 alimentos importados. 1 alimentos editados por si ficaram como estavam.',
    )
    const written = vi.mocked(repository.importInsa).mock.calls[0][0]
    expect(written.map((f) => f.insa_code)).toEqual(['100', '102'])
  })

  it('says why an own table could not be read', async () => {
    const repository = fakeRepository()
    render(<FoodsPage repository={repository} readWorkbook={() => Promise.reject(new Error('not a zip'))} />)
    await screen.findByRole('heading', { name: 'Alimentos (3)' })
    await userEvent.upload(screen.getByLabelText('Importar tabela própria'), new File(['x'], 'tabela.xlsx'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível ler o ficheiro. Use um Excel (.xlsx).')
    expect(repository.importOwn).not.toHaveBeenCalled()
  })

  it('says when the server is not configured', () => {
    render(<FoodsPage repository={null} />)
    expect(screen.getByText('O servidor ainda não está configurado neste website.')).toBeInTheDocument()
  })
})
