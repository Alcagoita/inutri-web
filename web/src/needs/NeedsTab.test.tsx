import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NeedsTab } from './NeedsTab'
import type { Assessment, NewAssessment, StartingData } from './model'
import type { NeedsRepository } from './repository'

// Made-up patients only.
const TODAY = '2026-12-05'
const ana = { id: 'p1', name: 'Ana Martins' }

const start = (): StartingData => ({
  record: { birth_date: '1984-03-12', height_cm: 166, sex: 'female' },
  activity_level: 'moderate',
  on_glp1: true,
  weight: { value: 92.4, measured_on: '2026-11-16' },
  waist: { value: 96, measured_on: '2026-11-16' },
})

function fakeRepository(data: StartingData = start(), assessments: Assessment[] = []) {
  const saved: NewAssessment[] = []
  const removed: string[] = []
  let list = [...assessments]
  const repo: NeedsRepository = {
    load: async () => ({ ...data, assessments: list }),
    latest: async () => list[0] ?? null,
    person: async () => data.record,
    save: async (_id, a) => {
      saved.push(a)
      list = [...list, { ...a, id: `a${list.length + 1}`, created_at: '2026-12-05T10:00:00Z' }]
    },
    remove: async (id) => {
      removed.push(id)
      list = list.filter((a) => a.id !== id)
    },
  }
  return { repo, saved, removed }
}

const earlier: Assessment = {
  id: 'old', assessed_on: '2026-09-01', created_at: '2026-09-01T10:00:00Z', weight_kg: 98, height_cm: 166, sex: 'female', age_years: 42,
  waist_cm: 101, activity_factor: 1.2, objective: 'lose', glp1: true, target_kcal: 1700, protein_pct: 30, carbs_pct: 40, fat_pct: 30,
}

describe('NeedsTab', () => {
  it('says what the clinical record still needs instead of calculating', async () => {
    render(<NeedsTab patient={ana} repository={fakeRepository({ ...start(), record: { birth_date: null, height_cm: 166, sex: null } }).repo} today={TODAY} />)
    expect(await screen.findByText('Para calcular, falta na ficha clínica o género e a data de nascimento.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir a ficha clínica' })).toHaveAttribute('href', '#/pacientes/p1/ficha')
    expect(screen.queryByRole('button', { name: 'Guardar cálculo' })).not.toBeInTheDocument()
  })

  it('starts from what the page knows and shows every result', async () => {
    render(<NeedsTab patient={ana} repository={fakeRepository().repo} today={TODAY} />)
    expect(await screen.findByLabelText('Peso (kg)')).toHaveValue('92,4')
    expect(screen.getByLabelText('Idade (anos)')).toHaveValue('42')
    expect(screen.getByLabelText('Fator de atividade')).toHaveValue('1,55')
    expect(screen.getByText('Privada · nunca aparece na app')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cálculos · Ana Martins' })).toBeInTheDocument()
    // Each calculation in its own card (INU-85).
    const card = (name: string) => within(screen.getByRole('region', { name }))
    expect(card('IMC').getByText('33,5 kg/m² · Obesidade I')).toBeInTheDocument()
    expect(card('Perímetro da cintura').getByText('96,0 cm · Risco muito aumentado')).toBeInTheDocument()
    expect(card('Peso ideal').getByText('60,6 kg · intervalo saudável 51,0–68,6 kg')).toBeInTheDocument()
    expect(card('Peso ajustado').getByText('68,6 kg · usado (IMC ≥ 30)')).toBeInTheDocument()
    const energy = card('Metabolismo basal e necessidades energéticas')
    expect(energy.getByText(/^1\s?591 kcal\/dia$/)).toBeInTheDocument()
    expect(energy.getByText(/^2\s?465 kcal\/dia$/)).toBeInTheDocument()
    expect(card('Necessidades hídricas').getByText('2,1–2,4 L por dia')).toBeInTheDocument()
    // Weight loss, GLP-1: protein at its floor of 25 %.
    expect(screen.getByLabelText('Energia (kcal/dia)')).toHaveValue('1965')
    expect(screen.getByLabelText('Proteína (%)')).toHaveValue('25')
    expect(screen.getByRole('cell', { name: '123 g' })).toBeInTheDocument()
  })

  it('the objective changes the starting targets until she types her own, and they can be put back', async () => {
    const user = userEvent.setup()
    render(<NeedsTab patient={ana} repository={fakeRepository({ ...start(), on_glp1: false }).repo} today={TODAY} />)
    await user.click(await screen.findByRole('radio', { name: 'Manutenção' }))
    expect(screen.getByLabelText('Energia (kcal/dia)')).toHaveValue('2465')
    expect(screen.getByLabelText('Proteína (%)')).toHaveValue('20')
    await user.clear(screen.getByLabelText('Energia (kcal/dia)'))
    await user.type(screen.getByLabelText('Energia (kcal/dia)'), '2200')
    await user.click(screen.getByRole('radio', { name: 'Ganho de massa' }))
    expect(screen.getByLabelText('Energia (kcal/dia)')).toHaveValue('2200')
    await user.click(screen.getByRole('button', { name: 'Repor os valores de partida' }))
    expect(screen.getByLabelText('Energia (kcal/dia)')).toHaveValue('2765')
  })

  it('saves the calculation with the date and shows it in the history', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository(start(), [earlier])
    render(<NeedsTab patient={ana} repository={repo} today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: 'Guardar cálculo' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Cálculo guardado com a data de 5 dez 2026.')
    expect(saved).toEqual([
      {
        assessed_on: TODAY, weight_kg: 92.4, height_cm: 166, sex: 'female', age_years: 42, waist_cm: 96, activity_factor: 1.55,
        objective: 'lose', glp1: true, target_kcal: 1965, protein_pct: 25, carbs_pct: 45, fat_pct: 30,
      },
    ])
    const history = within(screen.getByRole('region', { name: 'Cálculos anteriores' }))
    expect(history.getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual(['5 dez 2026', '1 set 2026'])
  })

  it('does not save percentages that do not add up to 100', async () => {
    const user = userEvent.setup()
    const { repo, saved } = fakeRepository()
    render(<NeedsTab patient={ana} repository={repo} today={TODAY} />)
    const fat = await screen.findByLabelText('Gordura (%)')
    await user.clear(fat)
    await user.type(fat, '25')
    await user.click(screen.getByRole('button', { name: 'Guardar cálculo' }))
    expect(screen.getAllByText('As percentagens têm de somar 100 % (agora somam 95 %).').length).toBeGreaterThan(0)
    expect(saved).toEqual([])
  })

  it('deletes a calculation saved by mistake, after confirming', async () => {
    const user = userEvent.setup()
    const { repo, removed } = fakeRepository(start(), [earlier])
    render(<NeedsTab patient={ana} repository={repo} today={TODAY} />)
    await user.click(await screen.findByRole('button', { name: 'Apagar o cálculo de 1 set 2026' }))
    await user.click(screen.getByRole('button', { name: 'Apagar mesmo' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Cálculo apagado.')
    expect(removed).toEqual(['old'])
    expect(screen.getByText('Ainda não há cálculos guardados.')).toBeInTheDocument()
  })
})
