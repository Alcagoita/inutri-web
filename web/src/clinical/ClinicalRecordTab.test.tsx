import { render, screen } from '@testing-library/react'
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
