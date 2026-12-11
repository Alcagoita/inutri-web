import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PatientPage } from './PatientPage'
import { PatientsError } from './repository'
import type { PatientRepository } from './patientRepository'
import type { ActivityLevel } from './model'
import type { ConsultDates, PatientPageData } from './summary'

// Made-up patients only.
const TODAY = '2026-12-03'

function fakeRepository(data: PatientPageData | null) {
  const saved: ConsultDates[] = []
  const levels: (ActivityLevel | null)[] = []
  const repo: PatientRepository = {
    async load() {
      return structuredClone(data)
    },
    async saveConsults(_id, dates) {
      if (dates.first_consult_date === '2000-01-01') throw new PatientsError('Não foi possível guardar as datas das consultas. Tente outra vez.')
      saved.push(dates)
      Object.assign(data!.patient, dates)
    },
    async saveActivityLevel(_id, level) {
      if (data!.patient.name === 'Sem Rede') throw new PatientsError('Não foi possível guardar o nível de atividade física. Tente outra vez.')
      levels.push(level)
      data!.patient.activity_level = level
    },
  }
  return { repo, saved, levels }
}

const noApp = (): PatientPageData => ({
  patient: {
    id: 'p3',
    name: 'Gil Matos',
    email: null,
    on_glp1: false,
    status: 'no_app',
    invited_at: null,
    activated_at: null,
    first_consult_date: '2026-11-20',
    next_consult_date: null,
    activity_level: null,
  },
  plans: [],
  measures: [{ measured_on: '2026-11-20', kind: 'weight', value: 70 }],
  doses: [],
  feedback: [],
})

const active = (): PatientPageData => ({
  patient: {
    id: 'p1',
    name: 'Ana Martins',
    email: 'ana.m@exemplo.pt',
    on_glp1: true,
    status: 'active',
    invited_at: '2026-08-30T10:00:00Z',
    activated_at: '2026-09-01T10:00:00Z',
    first_consult_date: '2026-09-01',
    next_consult_date: '2026-12-07',
    activity_level: null,
  },
  plans: [{ start_date: '2026-09-01', end_date: '2026-12-15' }],
  measures: [
    { measured_on: '2026-09-01', kind: 'weight', value: 92.4 },
    { measured_on: '2026-11-16', kind: 'weight', value: 86.1 },
  ],
  doses: [{ taken_on: '2026-10-27', medication: 'semaglutido', dose_mg: 5 }],
  feedback: [{ week_start: '2026-11-18', submitted_at: '2026-12-01T09:00:00Z' }],
})

describe('patient page', () => {
  it('shows name, group, plan, app status and next consult', async () => {
    render(<PatientPage id="p1" tab="resumo" repository={fakeRepository(active()).repo} today={TODAY} />)
    expect(await screen.findByRole('heading', { name: 'Ana Martins' })).toBeInTheDocument()
    const facts = within(screen.getByRole('list', { name: 'Sobre a paciente' }))
    expect(facts.getByText('Com GLP-1')).toBeInTheDocument()
    expect(facts.getByText('Plano ativo · 1 set – 15 dez 2026')).toBeInTheDocument()
    expect(facts.getByText('Ativa desde 1 set')).toBeInTheDocument()
    expect(facts.getByText('Próxima consulta · 7 dez 2026')).toBeInTheDocument()
    const summary = within(screen.getByRole('region', { name: 'Resumo' }))
    expect(summary.getByText('86,1 kg')).toBeInTheDocument()
    expect(summary.getByText('5 mg')).toBeInTheDocument()
    expect(summary.getByText('Semana 12')).toBeInTheDocument()
  })

  it('shows the target weight next to the current weight (INU-88)', async () => {
    render(<PatientPage id="p1" tab="resumo" repository={fakeRepository({ ...active(), target_weight_kg: 78 }).repo} today={TODAY} />)
    const summary = within(await screen.findByRole('region', { name: 'Resumo' }))
    expect(summary.getByText('86,1 kg')).toBeInTheDocument()
    expect(summary.getByText('Objetivo 78,0 kg')).toBeInTheDocument()
  })

  it('works for a patient without the app and without an email', async () => {
    render(<PatientPage id="p3" tab="resumo" repository={fakeRepository(noApp()).repo} today={TODAY} />)
    expect(await screen.findByRole('heading', { name: 'Gil Matos' })).toBeInTheDocument()
    expect(screen.getByText('Sem app')).toBeInTheDocument()
    expect(screen.getByText('Ainda sem plano')).toBeInTheDocument()
    expect(screen.getByText('Próxima consulta · por marcar')).toBeInTheDocument()
    expect(screen.getByText('70,0 kg')).toBeInTheDocument()
    expect(screen.getByText('Sem dados da app')).toBeInTheDocument()
    expect(screen.getByLabelText('Primeira consulta')).toHaveValue('2026-11-20')
  })

  it('the six tabs link to each other, the current one marked', async () => {
    render(<PatientPage id="p3" tab="ficha" repository={fakeRepository(noApp()).repo} today={TODAY} />)
    const tabs = within(await screen.findByRole('navigation', { name: 'Separadores da paciente' }))
    expect(tabs.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Resumo e evolução', '#/pacientes/p3'],
      ['Ficha clínica (privada)', '#/pacientes/p3/ficha'],
      ['Consultas', '#/pacientes/p3/consultas'],
      ['Cálculos', '#/pacientes/p3/calculos'],
      ['Plano', '#/pacientes/p3/plano'],
      ['Documentos', '#/pacientes/p3/documentos'],
    ])
    expect(tabs.getByRole('link', { name: 'Ficha clínica (privada)' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'Resumo' })).not.toBeInTheDocument()
  })

  it('sets the next consult and changes the first one', async () => {
    const { repo, saved } = fakeRepository(noApp())
    render(<PatientPage id="p3" tab="resumo" repository={repo} today={TODAY} />)
    const first = await screen.findByLabelText('Primeira consulta')
    await userEvent.clear(first)
    await userEvent.type(first, '2026-11-18')
    await userEvent.type(screen.getByLabelText('Próxima consulta'), '2026-12-18')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar datas' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Datas das consultas guardadas.')
    expect(saved).toEqual([{ first_consult_date: '2026-11-18', next_consult_date: '2026-12-18' }])
    expect(await screen.findByText('Próxima consulta · 18 dez 2026')).toBeInTheDocument()
  })

  it('checks the dates before saving', async () => {
    const { repo, saved } = fakeRepository(noApp())
    render(<PatientPage id="p3" tab="resumo" repository={repo} today={TODAY} />)
    await userEvent.type(await screen.findByLabelText('Próxima consulta'), '2026-11-01')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar datas' }))
    expect(screen.getByText('A próxima consulta não pode ser antes da primeira.')).toBeInTheDocument()
    expect(saved).toEqual([])
  })

  it('the activity level starts "Por definir" and saves at once, for a patient without the app (INU-68)', async () => {
    const { repo, levels } = fakeRepository(noApp())
    render(<PatientPage id="p3" tab="resumo" repository={repo} today={TODAY} />)
    const select = await screen.findByLabelText('Nível de atividade física')
    expect(select).toHaveValue('')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Por definir',
      'Sedentária',
      'Atividade moderada',
      'Atividade intensa',
    ])
    await userEvent.selectOptions(select, 'Atividade moderada')
    expect(await screen.findByRole('status')).toHaveTextContent('Nível de atividade física guardado.')
    expect(levels).toEqual(['moderate'])
    await userEvent.selectOptions(select, 'Por definir')
    expect(levels).toEqual(['moderate', null])
    expect(select).toHaveValue('')
  })

  it('shows the saved level, and puts it back when saving fails', async () => {
    const data = active()
    data.patient.activity_level = 'intense'
    data.patient.name = 'Sem Rede'
    render(<PatientPage id="p1" tab="resumo" repository={fakeRepository(data).repo} today={TODAY} />)
    const select = await screen.findByLabelText('Nível de atividade física')
    expect(select).toHaveValue('intense')
    await userEvent.selectOptions(select, 'Sedentária')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível guardar o nível de atividade física.')
    expect(select).toHaveValue('intense')
  })

  it('says when the patient is not hers', async () => {
    render(<PatientPage id="x" tab="resumo" repository={fakeRepository(null).repo} today={TODAY} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não encontrámos esta paciente entre as suas.')
    expect(screen.getByRole('link', { name: '← Pacientes' })).toHaveAttribute('href', '#/pacientes')
  })
})
