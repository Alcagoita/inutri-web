import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClinicalRecordTab } from './ClinicalRecordTab'
import type { AnamnesisSection, UsualDayMeal } from './anamnesis'
import type { ClinicalAttachment, ClinicalRecord } from './model'
import type { ClinicalRepository } from './repository'

// Made-up patients and records only.
const TODAY = '2026-12-04'
const gil = { id: 'pat-3', name: 'Gil Matos', first_consult_date: '2026-11-20' }

function fakeRepository(
  record: ClinicalRecord | null = null,
  attachments: ClinicalAttachment[] = [],
  sections: AnamnesisSection[] = [],
  meals: UsualDayMeal[] = [],
) {
  const calls: unknown[][] = []
  const repo: ClinicalRepository = {
    load: async () => ({ record, attachments, sections, meals }),
    saveSection: async (...args) => {
      calls.push(['saveSection', ...args])
    },
    saveMeals: async (...args) => {
      calls.push(['saveMeals', ...args])
    },
    saveRecord: async (...args) => {
      calls.push(['saveRecord', ...args])
    },
    attach: async (patientId, file, name) => {
      calls.push(['attach', patientId, file.name, name])
    },
    removeAttachment: async (a) => {
      calls.push(['removeAttachment', a.id])
    },
    link: async (a) => `https://eu.example/${a.id}`,
  }
  return { repo, calls }
}

describe('ClinicalRecordTab', () => {
  it('shows the private badge and fills a first record for a patient without the app', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    const onSaved = vi.fn()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} onSaved={onSaved} />)

    expect(await screen.findByText('Privada · nunca aparece na app')).toBeInTheDocument()
    expect(screen.getByLabelText('Nome completo')).toHaveValue('Gil Matos')
    await user.type(screen.getByLabelText(/Data de nascimento/), '1980-05-10')
    expect(screen.getByLabelText('Data de nascimento (46 anos)')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Altura (cm)'), '178')
    expect(screen.getByLabelText('Género')).toHaveValue('')
    await user.selectOptions(screen.getByLabelText('Género'), 'Masculino')
    await user.click(screen.getByRole('button', { name: 'Guardar ficha' }))

    expect(calls[0]).toEqual([
      'saveRecord',
      'pat-3',
      'Gil Matos',
      expect.objectContaining({ birth_date: '1980-05-10', sex: 'male', height_cm: 178, doctor: null }),
    ])
    expect(await screen.findByText('Ficha guardada.')).toBeInTheDocument()
    expect(onSaved).toHaveBeenCalled()
  })

  it('does not save with fields to fix', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
    await user.type(await screen.findByLabelText('Altura (cm)'), '1,78')
    await user.click(screen.getByRole('button', { name: 'Guardar ficha' }))
    expect(screen.getByText('Altura em centímetros, entre 50 e 250 (por exemplo 166).')).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  it('saves the initial and target weight, and the window works out the ideal and adjusted weight (INU-88)', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
    const window = within(await screen.findByRole('region', { name: 'Peso ideal e peso ajustado' }))
    expect(window.getByText('Para calcular, falta preencher a altura, o género e o peso inicial.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Altura (cm)'), '166')
    await user.selectOptions(screen.getByLabelText('Género'), 'Feminino')
    expect(window.getByText('Para calcular, falta preencher o peso inicial.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Peso inicial (kg)'), '90')
    expect(window.getByText('60,6 kg')).toBeInTheDocument()
    expect(window.getByText('51,0–68,6 kg')).toBeInTheDocument()
    expect(window.getByText('68,0 kg · usado (IMC ≥ 30)')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Peso objetivo (kg)'), '72,5')
    await user.click(screen.getByRole('button', { name: 'Guardar ficha' }))
    expect(calls[0]).toEqual(['saveRecord', 'pat-3', 'Gil Matos', expect.objectContaining({ initial_weight_kg: 90, target_weight_kg: 72.5 })])
  })

  it('fills both weights from the saved record', async () => {
    const { repo } = fakeRepository({
      birth_date: null, sex: 'male', profession: null, phone: null, height_cm: 178, doctor: null, initial_weight_kg: 84.2, target_weight_kg: 78,
    })
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
    expect(await screen.findByLabelText('Peso inicial (kg)')).toHaveValue('84,2')
    expect(screen.getByLabelText('Peso objetivo (kg)')).toHaveValue('78')
    expect(screen.getByText('69,7 kg')).toBeInTheDocument()
  })

  it('does not save a weight outside 20 to 400 kg', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
    await user.type(await screen.findByLabelText('Peso objetivo (kg)'), '7250')
    await user.click(screen.getByRole('button', { name: 'Guardar ficha' }))
    expect(screen.getByText('Peso em kg, entre 20 e 400 (por exemplo 72,5).')).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  it('notes of each consult are no longer here: they are in the Consultas tab', async () => {
    const { repo } = fakeRepository()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
    expect(await screen.findByRole('link', { name: 'Consultas' })).toHaveAttribute('href', '#/pacientes/pat-3/consultas')
    expect(screen.queryByRole('form', { name: 'Nova nota de consulta' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Consulta de')).not.toBeInTheDocument()
  })

  it('attaches, downloads and removes clinical documents', async () => {
    const user = userEvent.setup()
    const download = vi.fn()
    const { repo, calls } = fakeRepository(null, [{ id: 'a1', name: 'Análises agosto', storage_path: 'pat-3/a1.pdf', created_at: '2026-12-01T10:00:00Z' }])
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} download={download} />)

    await user.click(await screen.findByRole('button', { name: 'Descarregar Análises agosto' }))
    expect(download).toHaveBeenCalledWith('https://eu.example/a1')

    await user.click(screen.getByRole('button', { name: 'Anexar documento clínico' }))
    await user.upload(screen.getByLabelText(/Ficheiro/), new File(['%PDF'], 'perfil_lipidico.pdf', { type: 'application/pdf' }))
    expect(screen.getByLabelText('Nome')).toHaveValue('perfil lipidico')
    await user.click(screen.getByRole('button', { name: 'Anexar' }))
    expect(calls).toContainEqual(['attach', 'pat-3', 'perfil_lipidico.pdf', 'perfil lipidico'])

    await user.click(await screen.findByRole('button', { name: 'Retirar Análises agosto' }))
    await user.click(screen.getByRole('button', { name: 'Retirar mesmo' }))
    expect(calls).toContainEqual(['removeAttachment', 'a1'])
  })

  describe('the anamnesis (INU-102)', () => {
    const section = (over: Partial<AnamnesisSection>): AnamnesisSection => ({
      section: 'allergies',
      content: {},
      updated_at: '2026-12-10T10:00:00Z',
      updated_by: 'professional',
      patient_filled_at: null,
      ...over,
    })
    const form = (name: string) => within(screen.getByRole('form', { name }))

    it('without answers every section is blank, with a quick way to each one', async () => {
      const { repo } = fakeRepository()
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      const nav = within(await screen.findByRole('navigation', { name: 'Secções da anamnese' }))
      expect(nav.getAllByRole('button').map((b) => b.textContent)).toEqual([
        'História clínica', 'Medicação e suplementos', 'Alergias e intolerâncias', 'História do peso', 'Hábitos alimentares',
        'Dia alimentar habitual', 'Estilo de vida', 'Sintomas digestivos', 'Saúde da mulher', 'Motivação e objetivos',
      ])
      expect(screen.getAllByText('Em branco')).toHaveLength(10)
      expect(form('Alergias e intolerâncias').getByLabelText('Alergias')).toHaveValue('')
      expect(screen.queryByText(/Preenchido pela paciente/)).not.toBeInTheDocument()
      expect(form('Dia alimentar habitual').getByText('Ainda sem refeições.')).toBeInTheDocument()
    })

    it('shows the old record content in its section, with its date', async () => {
      const { repo } = fakeRepository(null, [], [
        section({ section: 'eating_habits', content: { notes: 'Hábitos antigos inventados' }, updated_at: '2026-11-20T10:00:00Z' }),
        section({ section: 'motivation_goals', content: { goals: 'Caminhar mais' }, updated_at: '2026-11-20T10:00:00Z' }),
      ])
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      await screen.findByRole('navigation', { name: 'Secções da anamnese' })
      expect(form('Hábitos alimentares').getByLabelText('Notas')).toHaveValue('Hábitos antigos inventados')
      expect(form('Hábitos alimentares').getByText('Alterado em 20/11/2026')).toBeInTheDocument()
      expect(form('Motivação e objetivos').getByLabelText('Objetivos')).toHaveValue('Caminhar mais')
    })

    it('marks the patient’s answers, and the professional edits and saves the section', async () => {
      const user = userEvent.setup()
      const { repo, calls } = fakeRepository(null, [], [
        section({ content: { allergies: 'Marisco' }, updated_by: 'patient', patient_filled_at: '2026-12-02T18:00:00Z', updated_at: '2026-12-02T18:00:00Z' }),
      ])
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      await screen.findByRole('navigation', { name: 'Secções da anamnese' })
      const allergies = form('Alergias e intolerâncias')
      expect(allergies.getByText('Preenchido pela paciente em 02/12/2026')).toBeInTheDocument()
      expect(allergies.getByLabelText('Alergias')).toHaveValue('Marisco')

      await user.type(allergies.getByLabelText('Intolerâncias'), ' Lactose ')
      await user.click(allergies.getByRole('button', { name: 'Guardar Alergias e intolerâncias' }))
      expect(calls).toEqual([['saveSection', 'pat-3', 'allergies', { allergies: 'Marisco', intolerances: 'Lactose' }]])
      expect(await screen.findByText('Alergias e intolerâncias: guardado.')).toBeInTheDocument()
    })

    it('a blank section saved blank creates nothing', async () => {
      const user = userEvent.setup()
      const { repo, calls } = fakeRepository()
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      await screen.findByRole('navigation', { name: 'Secções da anamnese' })
      await user.click(screen.getByRole('button', { name: 'Guardar Sintomas digestivos' }))
      expect(calls).toEqual([])
    })

    it('does not save a GLP-1 start date in the future', async () => {
      const user = userEvent.setup()
      const { repo, calls } = fakeRepository()
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      await screen.findByRole('navigation', { name: 'Secções da anamnese' })
      const medication = form('Medicação e suplementos')
      await user.type(medication.getByLabelText('GLP-1: desde'), '2027-01-10')
      await user.click(medication.getByRole('button', { name: 'Guardar Medicação e suplementos' }))
      expect(medication.getByText('GLP-1: a data não pode ser no futuro.')).toBeInTheDocument()
      expect(calls).toEqual([])
    })

    it('the usual food day: one line per meal, add and remove meals, snacks and weekend', async () => {
      const user = userEvent.setup()
      const meals: UsualDayMeal[] = [
        { id: 'm1', position: 1, name: 'Pequeno-almoço', time: '07:30:00', place: 'Casa', foods: 'Pão com manteiga', drinks: 'Café com leite', filled_by: 'patient', updated_at: '2026-12-02T18:00:00Z' },
        { id: 'm2', position: 2, name: 'Almoço', time: '13:00:00', place: 'Cantina', foods: 'Prato do dia', drinks: null, filled_by: 'patient', updated_at: '2026-12-02T18:00:00Z' },
      ]
      const { repo, calls } = fakeRepository(null, [], [
        section({ section: 'usual_day', content: { weekend: 'Janta fora' }, updated_by: 'patient', patient_filled_at: '2026-12-02T18:00:00Z', updated_at: '2026-12-02T18:00:00Z' }),
      ], meals)
      render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)
      await screen.findByRole('navigation', { name: 'Secções da anamnese' })
      const day = form('Dia alimentar habitual')
      expect(day.getByText('Preenchido pela paciente em 02/12/2026')).toBeInTheDocument()
      expect(day.getByLabelText('Diferenças ao fim de semana')).toHaveValue('Janta fora')
      const first = within(day.getByRole('group', { name: /Pequeno-almoço/ }))
      expect(first.getByLabelText('Hora')).toHaveValue('07:30')
      expect(first.getByLabelText('O que come e quantidade aproximada')).toHaveValue('Pão com manteiga')
      expect(first.getByText('· da paciente')).toBeInTheDocument()

      await user.click(day.getByRole('button', { name: 'Retirar Almoço' }))
      await user.click(day.getByRole('button', { name: 'Acrescentar refeição' }))
      const added = within(day.getByRole('group', { name: 'Refeição 2' }))
      await user.type(added.getByLabelText('Refeição'), 'Jantar')
      await user.type(added.getByLabelText('O que come e quantidade aproximada'), 'Sopa e peixe')
      await user.type(day.getByLabelText('Petiscos entre refeições'), 'Fruta a meio da tarde')
      await user.click(day.getByRole('button', { name: 'Guardar Dia alimentar habitual' }))

      expect(calls).toEqual([
        ['saveSection', 'pat-3', 'usual_day', { snacks: 'Fruta a meio da tarde', weekend: 'Janta fora' }],
        [
          'saveMeals',
          'pat-3',
          {
            save: [
              { id: 'm1', position: 1, name: 'Pequeno-almoço', time: '07:30', place: 'Casa', foods: 'Pão com manteiga', drinks: 'Café com leite' },
              { position: 2, name: 'Jantar', time: null, place: null, foods: 'Sopa e peixe', drinks: null },
            ],
            remove: ['m2'],
          },
        ],
      ])
    })
  })
})
