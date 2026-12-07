import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlanSheet } from './PlanSheet'
import type { Plan, PlanFood, PlanVersion, SheetMeal } from './model'
import type { PlanRepository } from './repository'
import type { Assessment } from '../needs/model'
import type { NeedsRepository } from '../needs/repository'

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

// A made-up calculation: 92,4 kg and 166 cm (IMC 33,5), target 1700 kcal at 25/45/30 % → 106 g, 191 g and 57 g.
const calculation: Assessment = {
  id: 'a1', assessed_on: '2026-12-01', created_at: '2026-12-01T10:00:00Z', weight_kg: 92.4, height_cm: 166, sex: 'female',
  age_years: 42, waist_cm: null, activity_factor: 1.55, objective: 'lose', glp1: true, target_kcal: 1700, protein_pct: 25,
  carbs_pct: 45, fat_pct: 30,
}
const needsRepository = (latest: Assessment | null): NeedsRepository => ({
  load: async () => {
    throw new Error('not used here')
  },
  latest: async () => latest,
  save: async () => undefined,
  remove: async () => undefined,
})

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

  it('shows the last calculation of the needs above the sheet, and the sums against its targets as she edits', async () => {
    const user = userEvent.setup()
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} needs={needsRepository(calculation)} />)

    const panel = within(await screen.findByRole('group', { name: 'Necessidades nutricionais' }))
    expect(panel.getByText('Necessidades · cálculo de 1 dez 2026')).toBeInTheDocument()
    expect(panel.getByText('92,4 kg')).toBeInTheDocument()
    expect(panel.getByText('33,5 kg/m² · Obesidade I')).toBeInTheDocument()
    expect(panel.getByText('60,6 kg')).toBeInTheDocument()
    // From IMC 30 the adjusted weight is used: 60,6 + 0,25 × (92,4 − 60,6).
    expect(panel.getByText('68,6 kg')).toBeInTheDocument()
    expect(panel.getByText('1700 kcal/dia')).toBeInTheDocument()
    expect(panel.getByText('106 g · 25 %')).toBeInTheDocument()
    expect(panel.getByText('191 g · 45 %')).toBeInTheDocument()
    expect(panel.getByText('57 g · 30 %')).toBeInTheDocument()
    expect(panel.getByText(/L por dia$/)).toBeInTheDocument()
    expect(panel.getByRole('link', { name: 'Ver no separador Necessidades' })).toHaveAttribute('href', '#/pacientes/pat1/necessidades')

    // 40 g of oats: 152 kcal, 5,2 g protein, 24 g carbs, 2,8 g fat.
    const day = within(screen.getByLabelText('Total do dia'))
    expect(day.getByText('meta 1700 · faltam 1548')).toBeInTheDocument()
    expect(day.getByText('meta 106 · faltam 101')).toBeInTheDocument()
    const grams = screen.getByLabelText('Quantidade de Flocos de aveia em gramas')
    await user.clear(grams)
    await user.type(grams, '500')
    // 500 g: 1900 kcal, 65 g protein, 300 g carbs, 35 g fat.
    expect(day.getByText('meta 1700 · mais 200')).toBeInTheDocument()
    expect(day.getByText('meta 106 · faltam 41')).toBeInTheDocument()
    expect(day.getByText('meta 191 · mais 109')).toBeInTheDocument()
    expect(day.getByText('meta 57 · faltam 22')).toBeInTheDocument()

    // Only for the professional: the printout (and so the PDF) never carries it.
    const paper = document.querySelector('.plan-print') as HTMLElement
    expect(paper).not.toHaveTextContent(/Necessidades|meta/)
  })

  it('without a calculation, says so and links to the needs tab', async () => {
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={gil} repository={repo} today={TODAY} needs={needsRepository(null)} />)
    const panel = within(await screen.findByRole('region', { name: 'Necessidades nutricionais' }))
    expect(panel.getByText('Ainda não há cálculo das necessidades.')).toBeInTheDocument()
    expect(panel.getByRole('link', { name: 'Calcular no separador Necessidades' })).toHaveAttribute('href', '#/pacientes/pat3/necessidades')
    expect(await screen.findByLabelText('Total do dia')).not.toHaveTextContent('meta')
  })
})
