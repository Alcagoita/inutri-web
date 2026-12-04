import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LibraryPage } from './LibraryPage'
import { PatientDocuments } from './PatientDocuments'
import type { LibraryDocument } from './model'
import type { DocumentRepository } from './repository'

// Made-up documents and patients only.
const doc = (id: string, name: string, patients = 0): LibraryDocument => ({
  id,
  name,
  storage_path: `prof-1/${id}-v1-x.pdf`,
  uploaded_at: '2026-12-02T10:00:00Z',
  updated_at: null,
  patients,
})

function fakeRepository(docs: LibraryDocument[], given: string[] = []) {
  const calls: unknown[][] = []
  let library = [...docs]
  const mine = new Set(given)
  const repo: DocumentRepository = {
    list: async () => library,
    given: async () => new Set(mine),
    upload: async (file, name, patientId) => {
      calls.push(['upload', file.name, name, patientId])
      const id = `new-${calls.length}`
      library = [...library, doc(id, name.trim(), patientId ? 1 : 0)]
      if (patientId) mine.add(id)
    },
    rename: async (id, name) => {
      calls.push(['rename', id, name])
    },
    replace: async (d, file) => {
      calls.push(['replace', d.id, file.name])
    },
    remove: async (d) => {
      calls.push(['remove', d.id])
      library = library.filter((x) => x.id !== d.id)
    },
    give: async (patientId, id, on) => {
      calls.push(['give', patientId, id, on])
    },
    link: async (d, download) => `https://eu.example/${d.id}?download=${download}`,
  }
  const files = { download: vi.fn(), print: vi.fn(async () => {}) }
  return { repo, calls, files }
}

const pdf = new File(['%PDF-1.4'], 'lista-de_compras.pdf', { type: 'application/pdf' })

describe('LibraryPage', () => {
  it('lists the library with how many patients have each document', async () => {
    const { repo, files } = fakeRepository([doc('a', 'Registo de fome', 0), doc('b', 'Guia do prato', 3)])
    render(<LibraryPage repository={repo} files={files} />)
    const items = within(await screen.findByRole('list', { name: 'Documentos da biblioteca' })).getAllByRole('listitem')
    expect(within(items[0]).getByText('Guia do prato')).toBeInTheDocument()
    expect(within(items[0]).getByText(/Dado a 3 pacientes/)).toBeInTheDocument()
    expect(within(items[1]).getByText(/Ainda não foi dado a nenhuma paciente/)).toBeInTheDocument()
  })

  it('uploads a document, named from its file', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([])
    render(<LibraryPage repository={repo} files={files} />)
    expect(await screen.findByText(/A biblioteca ainda está vazia/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ Carregar documento' }))
    await user.upload(screen.getByLabelText(/Ficheiro/), pdf)
    expect(screen.getByLabelText('Nome')).toHaveValue('lista de compras')
    await user.click(screen.getByRole('button', { name: 'Carregar' }))
    expect(calls).toEqual([['upload', 'lista-de_compras.pdf', 'lista de compras', undefined]])
    expect(await screen.findByText('"lista de compras" está na biblioteca.')).toBeInTheDocument()
  })

  it('refuses a file that is not PDF or an image', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const { repo, calls, files } = fakeRepository([])
    render(<LibraryPage repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: '+ Carregar documento' }))
    await user.upload(screen.getByLabelText(/Ficheiro/), new File(['x'], 'notas.docx'))
    await user.click(screen.getByRole('button', { name: 'Carregar' }))
    expect(screen.getByText('Só PDF ou imagens (PNG, JPG).')).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  it('renames and replaces the file, saying who gets the new version', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([doc('b', 'Guia do prato', 3)])
    render(<LibraryPage repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: 'Mudar o nome de Guia do prato' }))
    const input = screen.getByLabelText('Novo nome para Guia do prato')
    await user.clear(input)
    await user.type(input, 'Guia do prato equilibrado')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(calls).toContainEqual(['rename', 'b', 'Guia do prato equilibrado'])

    await user.click(await screen.findByRole('button', { name: 'Trocar o ficheiro de Guia do prato' }))
    await user.upload(screen.getByTestId('replace-file'), pdf)
    expect(calls).toContainEqual(['replace', 'b', 'lista-de_compras.pdf'])
    expect(await screen.findByText(/As 3 pacientes que o têm veem a versão nova, marcada como "Atualizado"/)).toBeInTheDocument()
  })

  it('warns how many patients have a document before removing it', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([doc('b', 'Guia do prato', 2)])
    render(<LibraryPage repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: 'Retirar Guia do prato' }))
    expect(screen.getByText(/2 pacientes têm "Guia do prato"/)).toBeInTheDocument()
    expect(calls).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Retirar da biblioteca e das pacientes' }))
    expect(calls).toEqual([['remove', 'b']])
    expect(await screen.findByText('"Guia do prato" foi retirado da biblioteca.')).toBeInTheDocument()
  })
})

describe('PatientDocuments', () => {
  const ana = { id: 'pat-1', name: 'Ana Martins', status: 'active' }
  const gil = { id: 'pat-3', name: 'Gil Matos', status: 'no_app' }

  it('shows the library with hers ticked first, and gives or takes back each document', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([doc('a', 'Guia do prato'), doc('b', 'Registo de fome')], ['b'])
    render(<PatientDocuments patient={ana} repository={repo} files={files} />)

    const boxes = await screen.findAllByRole('checkbox')
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, false])
    expect(screen.getByText(/1 documento dado a Ana/)).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: /Guia do prato/ }))
    expect(calls).toEqual([['give', 'pat-1', 'a', true]])
    expect(screen.getByText('"Guia do prato" foi dado a Ana. Aparece-lhe na app.')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /Registo de fome/ }))
    expect(calls).toContainEqual(['give', 'pat-1', 'b', false])
  })

  it('uploads from her page: into the library and given to her', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([])
    render(<PatientDocuments patient={gil} repository={repo} files={files} />)
    expect(await screen.findByText(/Gil não usa a app: descarregue ou imprima/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Carregar documento para Gil' }))
    await user.upload(screen.getByLabelText(/Ficheiro/), pdf)
    await user.click(screen.getByRole('button', { name: 'Carregar e dar a Gil' }))
    expect(calls).toEqual([['upload', 'lista-de_compras.pdf', 'lista de compras', 'pat-3']])
    expect(await screen.findByRole('checkbox', { name: /lista de compras/ })).toBeChecked()
  })

  it('downloads and prints each document, with or without the app', async () => {
    const user = userEvent.setup()
    const { repo, files } = fakeRepository([doc('a', 'Guia do prato')])
    render(<PatientDocuments patient={gil} repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: 'Descarregar Guia do prato' }))
    expect(files.download).toHaveBeenCalledWith('https://eu.example/a?download=true')
    await user.click(screen.getByRole('button', { name: 'Imprimir Guia do prato' }))
    expect(files.print).toHaveBeenCalledWith('https://eu.example/a?download=false')
  })
})
