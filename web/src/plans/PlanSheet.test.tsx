import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlanSheet } from './PlanSheet'
import type { Plan, PlanFood, PlanVersion, SheetMeal } from './model'
import type { PlanRepository } from './repository'

// Made-up patients, foods and plans only.
const TODAY = '2026-12-03'
const oats: PlanFood = { id: 'f1', name: 'Flocos de aveia', source: 'insa', kcal: 380, protein_g: 13, carbs_g: 60, fat_g: 7, fibre_g: 10 }
const yoghurt: PlanFood = { id: 'f2', name: 'Iogurte natural', source: 'manual', kcal: 60, protein_g: 10, carbs_g: 4, fat_g: 0, fibre_g: 0 }

const gil = { id: 'pat3', name: 'Gil Matos', on_glp1: false, first_consult_date: '2026-11-30' }
const ana = { id: 'pat1', name: 'Ana Martins', on_glp1: true, first_consult_date: '2026-11-01' }

type SaveInput = Parameters<PlanRepository['save']>[0]

function fakeRepository(
  plans: Plan[] = [],
  versions: PlanVersion[] = [],
  meals: SheetMeal[] = [],
): { repo: PlanRepository; saved: SaveInput[] } {
  const saved: SaveInput[] = []
  const repo: PlanRepository = {
    list: async () => ({ plans, versions }),
    content: async () => ({ note: 'Beber água.', meals }),
    foods: async () => [oats, yoghurt],
    save: async (input) => {
      saved.push(input)
      return input.planId ?? 'p-new'
    },
  }
  return { repo, saved }
}

const running: Plan = { id: 'p1', start_date: '2026-11-20', end_date: '2026-12-17', medication_weekday: 3 }
const v1: PlanVersion = { id: 'v1', plan_id: 'p1', version: 1, status: 'published', note_to_patient: 'Beber água.', published_at: '2026-11-16T10:00:00Z' }
const breakfast: SheetMeal = { key: 'm1', name: 'Pequeno-almoço', items: [{ key: 'i1', food: oats, grams: '40' }] }

describe('PlanSheet', () => {
  it('builds a first plan by hand: meals, foods from the base, grams, and the sums follow', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository()
    render(<PlanSheet patient={gil} repository={repo} today={TODAY} />)

    expect(await screen.findByText('Gil Matos ainda não tem plano.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Criar plano' }))
    expect(screen.getByLabelText('Início')).toHaveValue(TODAY)
    expect(screen.getByLabelText('Fim')).toHaveValue('2026-12-30')
    // Without GLP-1 there is no medication day; the feedback day comes from the first consult (INU-54).
    expect(screen.queryByLabelText(/Dia da toma/)).not.toBeInTheDocument()
    expect(screen.getByText(/O feedback semanal abre a 8 dez 2026/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Refeição' }))
    await user.type(screen.getByLabelText('Nome da refeição 1'), 'Pequeno-almoço')
    await user.type(screen.getByLabelText('Procurar alimento para Pequeno-almoço'), 'aveia')
    await user.click(screen.getByRole('button', { name: 'Flocos de aveia' }))
    const grams = screen.getByLabelText('Quantidade de Flocos de aveia em gramas')
    await user.clear(grams)
    await user.type(grams, '40')

    const total = within(screen.getByRole('table')).getByText('Total do dia').closest('tr')!
    expect(within(total).getByText('152')).toBeInTheDocument()
    expect(within(total).getByText('5,2')).toBeInTheDocument()
    const day = within(screen.getByLabelText('Total do dia'))
    expect(day.getByText('152 kcal')).toBeInTheDocument()
    // 5.2 g × 4 / 152 kcal = 14 %
    expect(day.getByText('14% da energia')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Plano' })).getByText(/Instituto Nacional de Saúde Doutor Ricardo Jorge/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Publicar na app' }))
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ patientId: 'pat3', planId: null, publish: true, endOther: null })
    expect(saved[0].sheet.meals[0].items[0]).toMatchObject({ food: oats, grams: '40' })
    expect(await screen.findByText(/Plano publicado/)).toBeInTheDocument()
  })

  it('opens the running plan with its version; saving a draft keeps the published version in the app', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} />)

    expect(await screen.findByText('Versão 1 · publicada a 16 nov 2026')).toBeInTheDocument()
    expect(screen.getByLabelText('Dia da toma (lembrete na app)')).toHaveValue('3')
    expect(screen.getByLabelText('Nota para Ana')).toHaveValue('Beber água.')
    expect(screen.getByText(/A decorrer · v1 a 16 nov 2026/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Dia da toma (lembrete na app)'), 'Sexta-feira')
    expect(screen.getByText(/alterações por guardar/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar rascunho' }))
    expect(saved[0]).toMatchObject({ planId: 'p1', publish: false, versions: [v1] })
    expect(saved[0].sheet.medication_weekday).toBe(5)
    expect(await screen.findByText(/A app continua a mostrar a última versão publicada/)).toBeInTheDocument()
  })

  it('does not save with fields to fix', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} />)

    await user.clear(await screen.findByLabelText('Nome da refeição 1'))
    await user.clear(screen.getByLabelText('Quantidade de Flocos de aveia em gramas'))
    await user.click(screen.getByRole('button', { name: 'Publicar na app' }))
    expect(saved).toHaveLength(0)
    expect(screen.getByText('Dê um nome a cada refeição.')).toBeInTheDocument()
    expect(screen.getByText('Cada alimento precisa de uma quantidade em gramas, maior que 0.')).toBeInTheDocument()
  })

  it('a new plan starting while another runs asks before ending that one the day before', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Novo plano' }))
    expect(screen.getByLabelText('Início')).toHaveValue('2026-12-18')
    await user.clear(screen.getByLabelText('Início'))
    await user.type(screen.getByLabelText('Início'), '2026-12-10')
    await user.click(screen.getByRole('button', { name: 'Guardar rascunho' }))
    expect(saved).toHaveLength(0)
    expect(screen.getByText(/esse plano passa a terminar a 9 dez 2026/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Terminar o plano anterior e guardar' }))
    expect(saved[0]).toMatchObject({ planId: null, endOther: { planId: 'p1', end_date: '2026-12-09' } })
  })

  it('prints the plan or saves it as a PDF in the browser, draft or published', async () => {
    const user = userEvent.setup()
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} professional="Dra. Teste Exemplo" />)
    await user.click(await screen.findByRole('button', { name: 'Imprimir / Guardar PDF' }))
    expect(print).toHaveBeenCalled()
    const paper = document.querySelector('.plan-print') as HTMLElement
    expect(paper).toHaveTextContent('Plano alimentar de Ana Martins')
    expect(paper).toHaveTextContent('Plano de 20 nov a 17 dez 2026')
    expect(paper).toHaveTextContent('Flocos de aveia40 g')
    expect(paper).toHaveTextContent('Beber água.')
    expect(paper).toHaveTextContent('Dra. Teste Exemplo')
    expect(paper).toHaveTextContent('3 de dezembro de 2026')
    expect(paper).toHaveTextContent('Fonte: Base de Dados da Composição de Alimentos')
    print.mockRestore()
  })
})
