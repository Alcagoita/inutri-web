import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ClinicalRecordTab } from './ClinicalRecordTab'
import type { ClinicalAttachment, ClinicalNote, ClinicalRecord } from './model'
import type { ClinicalRepository } from './repository'

// Made-up patients and records only.
const TODAY = '2026-12-04'
const gil = { id: 'pat-3', name: 'Gil Matos', first_consult_date: '2026-11-20' }

function fakeRepository(record: ClinicalRecord | null = null, notes: ClinicalNote[] = [], attachments: ClinicalAttachment[] = []) {
  const calls: unknown[][] = []
  let saved = [...notes]
  const repo: ClinicalRepository = {
    load: async () => ({ record, notes: saved, attachments }),
    saveRecord: async (...args) => {
      calls.push(['saveRecord', ...args])
    },
    addNote: async (patientId, consult_date, text) => {
      calls.push(['addNote', patientId, consult_date, text])
      saved = [...saved, { id: `n${saved.length + 1}`, consult_date, text, created_at: '2026-12-04T10:00:00Z' }]
    },
    updateNote: async (...args) => {
      calls.push(['updateNote', ...args])
    },
    removeNote: async (id) => {
      calls.push(['removeNote', id])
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

  it('the first note comes with the first consult date; notes show newest first', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository()
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)

    expect(await screen.findByLabelText('Consulta de')).toHaveValue('2026-11-20')
    await user.type(screen.getByLabelText('Notas'), 'Avaliação inicial e objetivos.')
    await user.click(screen.getByRole('button', { name: 'Guardar nota' }))
    expect(calls).toEqual([['addNote', 'pat-3', '2026-11-20', 'Avaliação inicial e objetivos.']])
    expect(await screen.findByText('20 nov 2026 · primeira consulta')).toBeInTheDocument()
    // The next note defaults to today.
    expect(screen.getByLabelText('Consulta de')).toHaveValue(TODAY)

    await user.type(screen.getByLabelText('Notas'), 'Segunda consulta.')
    await user.click(screen.getByRole('button', { name: 'Guardar nota' }))
    const items = within(await screen.findByRole('list', { name: /da mais recente/ })).getAllByRole('listitem')
    expect(within(items[0]).getByText('4 dez 2026')).toBeInTheDocument()
    expect(within(items[1]).getByText('20 nov 2026 · primeira consulta')).toBeInTheDocument()
  })

  it('edits and deletes a note', async () => {
    const user = userEvent.setup()
    const { repo, calls } = fakeRepository(null, [{ id: 'n1', consult_date: '2026-11-20', text: 'Antiga', created_at: '2026-11-20T10:00:00Z' }])
    render(<ClinicalRecordTab patient={gil} repository={repo} today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Editar a nota de 20 nov 2026' }))
    const form = screen.getByRole('form', { name: 'Editar a nota de 20 nov 2026' })
    await user.clear(within(form).getByLabelText('Notas'))
    await user.type(within(form).getByLabelText('Notas'), 'Corrigida')
    await user.click(within(form).getByRole('button', { name: 'Guardar nota' }))
    expect(calls).toContainEqual(['updateNote', 'n1', '2026-11-20', 'Corrigida'])

    await user.click(await screen.findByRole('button', { name: 'Apagar a nota de 20 nov 2026' }))
    await user.click(screen.getByRole('button', { name: 'Apagar mesmo' }))
    expect(calls).toContainEqual(['removeNote', 'n1'])
  })

  it('attaches, downloads and removes clinical documents', async () => {
    const user = userEvent.setup()
    const download = vi.fn()
    const { repo, calls } = fakeRepository(null, [], [{ id: 'a1', name: 'Análises agosto', storage_path: 'pat-3/a1.pdf', created_at: '2026-12-01T10:00:00Z' }])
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
