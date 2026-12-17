import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlanSheet } from './PlanSheet'
import type { Plan, PlanFood, PlanVersion, SheetMeal } from './model'
import type { Person } from './microTargets'
import type { PlanRepository } from './repository'
import type { Assessment } from '../needs/model'
import type { NeedsRepository } from '../needs/repository'
import type { ProfileRepository } from '../profile/repository'

// Made-up patients, foods and plans only.
const TODAY = '2026-12-03'
const oats: PlanFood = { id: 'f1', name: 'Flocos de aveia', source: 'insa', kcal: 380, protein_g: 13, carbs_g: 60, fat_g: 7, fibre_g: 10, sugars_g: 1, saturated_fat_g: 1.2, calcium_mg: 50 }
const yoghurt: PlanFood = { id: 'f2', name: 'Iogurte natural', source: 'manual', kcal: 60, protein_g: 10, carbs_g: 4, fat_g: 0, fibre_g: 0, sugars_g: 4, saturated_fat_g: null, calcium_mg: 120 }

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
const needsRepository = (latest: Assessment | null, person: Person | null = { sex: 'female', birth_date: '1984-03-12' }): NeedsRepository => ({
  load: async () => {
    throw new Error('not used here')
  },
  latest: async () => latest,
  person: async () => person,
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

    const total = screen.getByText('Total do dia', { selector: 'td' }).closest('tr')!
    expect(within(total).getByText('152')).toBeInTheDocument()
    expect(within(total).getByText('5,2')).toBeInTheDocument()
    // The sums at the top of the sheet; without the calculations repository there are no targets.
    const day = within(screen.getByRole('group', { name: 'Metas e total do dia' }))
    expect(day.getByRole('cell', { name: '152 kcal' })).toBeInTheDocument()
    // 5.2 g × 4 / 152 kcal = 14 %
    expect(day.getByRole('cell', { name: '5,2 g · 14 %' })).toBeInTheDocument()
    expect(day.queryByRole('columnheader', { name: 'Meta' })).not.toBeInTheDocument()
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
    // The cover (INU-83): the title, the patient, the date and the message; no next consult booked.
    expect(within(paper).getByRole('heading', { name: 'Plano alimentar', hidden: true })).toBeInTheDocument()
    expect(paper).toHaveTextContent('ParaAna Martins')
    expect(paper).toHaveTextContent('Data3 de dezembro de 2026')
    expect(paper).not.toHaveTextContent('Próxima consulta')
    expect(paper).toHaveTextContent('Este plano foi feito para ti')
    // "O teu dia": the patient plan (INU-82), the text with the quantity first and the meal's totals, not the calculations.
    expect(within(paper).getByRole('heading', { name: 'O teu dia', hidden: true })).toBeInTheDocument()
    expect(paper.querySelector('.print-meal .print-icon')).toHaveAttribute('data-icon', 'sun')
    expect(paper).toHaveTextContent('40 g de flocos de aveia')
    expect(paper).toHaveTextContent('152 kcal · proteína 5,2 g · hidratos 24,0 g · gordura 2,8 g')
    expect(paper).toHaveTextContent('Fonte: Base de Dados da Composição de Alimentos')
    // Her note at the end, signed with her name; the footer without a profile has her name only.
    expect(paper).toHaveTextContent('Nota da tua nutricionistaBeber água.Dra. Teste Exemplo')
    expect(paper.querySelector('.print-footer')).toHaveTextContent(/^Dra\. Teste Exemplo$/)
    print.mockRestore()
  })

  it('puts her contacts at the foot of every page and the next consult on the cover', async () => {
    const profile: ProfileRepository = {
      load: async () => ({ name: 'Dra. Teste Exemplo', email: 'teste@example.com', license_number: '0000N', phone: '910 000 000' }),
      save: async () => undefined,
    }
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={{ ...ana, next_consult_date: '2027-01-15' }} repository={repo} today={TODAY} profile={profile} />)
    await screen.findByRole('button', { name: 'Imprimir / Guardar PDF' })
    const paper = document.querySelector('.plan-print') as HTMLElement
    expect(await within(paper).findByText('Dra. Teste Exemplo · Cédula profissional 0000N · 910 000 000 · teste@example.com')).toBeInTheDocument()
    expect(paper).toHaveTextContent('Próxima consulta15 de janeiro de 2027')
    // On the cover, her name and under it the contacts (INU-114).
    expect(paper.querySelector('.print-cover-foot')).toHaveTextContent(
      'Dra. Teste ExemploCédula profissional 0000N · 910 000 000 · teste@example.com',
    )
  })

  it('shows the targets of the last calculation at the top of the sheet, next to the sums, as she edits', async () => {
    const user = userEvent.setup()
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} needs={needsRepository(calculation)} />)

    const block = await screen.findByRole('group', { name: 'Metas e total do dia' })
    const top = within(block)
    expect(top.getByText('Metas do plano · cálculo de 1 dez 2026')).toBeInTheDocument()
    const row = (label: string) => within(top.getByRole('cell', { name: label }).closest('tr')!)
    // 40 g of oats: 152 kcal, 5,2 g protein, 24 g carbs, 2,8 g fat.
    expect(row('Energia').getByRole('cell', { name: '1700 kcal' })).toBeInTheDocument()
    expect(row('Energia').getByText('faltam 1548')).toBeInTheDocument()
    expect(row('Proteína').getByRole('cell', { name: '106 g · 25 %' })).toBeInTheDocument()
    expect(row('Proteína').getByText('faltam 101')).toBeInTheDocument()
    expect(row('Hidratos de carbono').getByRole('cell', { name: '191 g · 45 %' })).toBeInTheDocument()
    expect(row('Gordura').getByRole('cell', { name: '57 g · 30 %' })).toBeInTheDocument()
    // Only the targets: no BMI, ideal weight or adjusted weight here.
    expect(block).not.toHaveTextContent(/IMC|Peso ideal|Peso ajustado/)
    expect(top.getByRole('link', { name: 'Ver no separador Cálculos' })).toHaveAttribute('href', '#/pacientes/pat1/calculos')

    const grams = screen.getByLabelText('Quantidade de Flocos de aveia em gramas')
    await user.clear(grams)
    await user.type(grams, '500')
    // 500 g: 1900 kcal, 65 g protein, 300 g carbs, 35 g fat.
    expect(row('Energia').getByText('mais 200')).toBeInTheDocument()
    expect(row('Proteína').getByText('faltam 41')).toBeInTheDocument()
    expect(row('Hidratos de carbono').getByText('mais 109')).toBeInTheDocument()
    expect(row('Gordura').getByText('faltam 22')).toBeInTheDocument()
    // Micronutrients: the day sums. 500 g of oats: 50 g fibre, 5 g sugars, 6 g saturated fat, 250 mg calcium.
    const micro = top
    expect(micro.getByText('Fibra').nextSibling).toHaveTextContent('50,0 g')
    expect(micro.getByText('Açúcares').nextSibling).toHaveTextContent('5,0 g')
    expect(micro.getByText('Gordura saturada').nextSibling).toHaveTextContent('6,0 g')
    expect(micro.getByText('Cálcio').nextSibling).toHaveTextContent('250,0 mg')

    // Only for the professional: the printout (and so the PDF) never carries it.
    const paper = document.querySelector('.plan-print') as HTMLElement
    expect(paper).not.toHaveTextContent(/Metas|meta|faltam|máximo|referência|Micronutrientes/)
  })

  it('without a calculation, says so and links to the Cálculos tab; a food without a value makes a sum incomplete', async () => {
    const withYoghurt: SheetMeal = { ...breakfast, items: [...breakfast.items, { key: 'i2', food: yoghurt, grams: '125' }] }
    const { repo } = fakeRepository([running], [v1], [withYoghurt])
    render(<PlanSheet patient={gil} repository={repo} today={TODAY} needs={needsRepository(null)} />)
    const top = within(await screen.findByRole('group', { name: 'Metas e total do dia' }))
    expect(top.getByText('Ainda não há cálculos para esta paciente.')).toBeInTheDocument()
    expect(top.getByRole('link', { name: 'Abrir o separador Cálculos' })).toHaveAttribute('href', '#/pacientes/pat3/calculos')
    expect(top.queryByRole('columnheader', { name: 'Meta' })).not.toBeInTheDocument()
    // The yoghurt has no saturated fat value: the sum counts the oats only and says so.
    expect(top.getByText('Gordura saturada').nextSibling).toHaveTextContent('0,5 g · sem valor em 1 alimento')
    expect(top.getByText('Cálcio').nextSibling).toHaveTextContent('170,0 mg')
  })

  it('shows the six micronutrient targets with sum and difference, as she edits, even without a calculation (INU-109)', async () => {
    const user = userEvent.setup()
    const { repo } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={gil} repository={repo} today={TODAY} needs={needsRepository(null)} />)
    const micro = within(await screen.findByRole('table', { name: 'Micronutrientes' }))
    expect(await micro.findByRole('columnheader', { name: 'Meta de referência' })).toBeInTheDocument()
    const cells = (label: string) =>
      within(micro.getByText(label).closest('tr')!).getAllByRole('cell').map((c) => c.textContent)

    // 40 g of oats: 152 kcal, 4 g fibre, 20 mg calcium, 0.4 g sugars, 0.5 g saturated fat.
    expect(cells('Fibra')).toEqual(['Fibra', '4,0 g', 'mínimo 25 g', 'faltam 21 g'])
    expect(cells('Cálcio')).toEqual(['Cálcio', '20,0 mg', 'mínimo 950 mg', 'faltam 930 mg'])
    expect(cells('Gordura saturada').slice(1)).toEqual(['0,5 g', 'menos de 1,7 g · 10 % da energia do plano', 'abaixo do máximo em 1,2 g'])
    expect(micro.getByText('A soma é de açúcares totais; a referência da OMS é para açúcares livres.')).toBeInTheDocument()
    // The food base keeps no iron and no sodium: the target shows, the sum is never 0.
    expect(cells('Ferro')).toEqual(['Ferro', 'sem dados na base de alimentos', 'mínimo 16 mg', ''])
    expect(cells('Sódio')).toEqual(['Sódio', 'sem dados na base de alimentos', 'máximo 2 g', ''])
    expect(screen.queryByText(/valor mais exigente/)).not.toBeInTheDocument()

    const grams = screen.getByLabelText('Quantidade de Flocos de aveia em gramas')
    await user.clear(grams)
    await user.type(grams, '300')
    expect(cells('Fibra')[3]).toBe('acima do mínimo em 5 g')
  })

  it('without the sex and birth date, shows the stricter references and says what is missing; none under 18 (INU-109)', async () => {
    const { repo } = fakeRepository([running], [v1], [breakfast])
    const { unmount } = render(<PlanSheet patient={gil} repository={repo} today={TODAY} needs={needsRepository(null, null)} />)
    const note = await screen.findByText(/valor mais exigente/)
    expect(note).toHaveTextContent('Faltam o género e a data de nascimento na ficha clínica')
    expect(within(note).getByRole('link', { name: 'ficha clínica' })).toHaveAttribute('href', '#/pacientes/pat3/ficha')
    expect(screen.getByText('mínimo 1000 mg')).toBeInTheDocument()
    expect(screen.getByText('mínimo 16 mg')).toBeInTheDocument()
    unmount()

    render(<PlanSheet patient={gil} repository={repo} today={TODAY} needs={needsRepository(null, { sex: 'female', birth_date: '2010-01-01' })} />)
    expect(await screen.findByText(/os valores de referência são para adultos/)).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Meta de referência' })).not.toBeInTheDocument()
  })

  it('has the patient plan next to the calculations: time, text from the calculations, editing, refreshing and values (INU-82)', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository([running], [v1], [breakfast])
    render(<PlanSheet patient={ana} repository={repo} today={TODAY} />)

    const window = within(await screen.findByRole('region', { name: 'Plano da paciente' }))
    const text = window.getByLabelText('Texto de Pequeno-almoço para a paciente')
    expect(text).toHaveValue('40 g de flocos de aveia')
    expect(window.getByText('Acompanha os cálculos.')).toBeInTheDocument()
    expect(window.getByText('152 kcal · proteína 5,2 g · hidratos 24,0 g · gordura 2,8 g')).toBeInTheDocument()

    // While she has not edited it, the text follows the calculations.
    const grams = screen.getByLabelText('Quantidade de Flocos de aveia em gramas')
    await user.clear(grams)
    await user.type(grams, '50')
    expect(text).toHaveValue('50 g de flocos de aveia')

    // Once edited, it stays.
    await user.clear(text)
    await user.type(text, 'Papas de aveia com canela')
    await user.clear(grams)
    await user.type(grams, '60')
    expect(text).toHaveValue('Papas de aveia com canela')
    expect(window.getByText('Texto editado: os cálculos já não o mudam.')).toBeInTheDocument()

    // "Atualizar a partir dos cálculos" brings the generated text back.
    await user.click(window.getByRole('button', { name: 'Atualizar a partir dos cálculos' }))
    expect(text).toHaveValue('60 g de flocos de aveia')

    await user.type(window.getByLabelText('Hora de Pequeno-almoço'), '08:30')
    await user.click(window.getByRole('checkbox', { name: 'Mostrar valores nutricionais à paciente' }))
    expect(window.queryByText(/kcal · proteína/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Publicar na app' }))
    expect(saved[0].publish).toBe(true)
    expect(saved[0].sheet.meals[0]).toMatchObject({ time: '08:30', patient_text: null, show_nutrition: false })
  })
})
