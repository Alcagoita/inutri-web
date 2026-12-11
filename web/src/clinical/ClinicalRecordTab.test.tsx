import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClinicalRecordTab } from './ClinicalRecordTab'
import type { ClinicalAttachment, ClinicalRecord } from './model'
import type { ClinicalRepository } from './repository'

// Made-up patients and records only.
const TODAY = '2026-12-04'
const gil = { id: 'pat-3', name: 'Gil Matos', first_consult_date: '2026-11-20' }

function fakeRepository(record: ClinicalRecord | null = null, attachments: ClinicalAttachment[] = []) {
  const calls: unknown[][] = []
  const repo: ClinicalRepository = {
    load: async () => ({ record, attachments }),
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
    await user.type(screen.getByLabelText('Alergias e intolerâncias'), 'Nenhuma conhecida')
    await user.click(screen.getByRole('button', { name: 'Guardar ficha' }))

    expect(calls[0]).toEqual([
      'saveRecord',
      'pat-3',
      'Gil Matos',
      expect.objectContaining({ birth_date: '1980-05-10', sex: 'male', height_cm: 178, allergies: 'Nenhuma conhecida', goals: null }),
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
      birth_date: null, sex: 'male', profession: null, phone: null, height_cm: 178, doctor: null, history: null, usual_medication: null,
      allergies: null, lab_results: null, habits: null, weight_history: null, goals: null, initial_weight_kg: 84.2, target_weight_kg: 78,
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
})
