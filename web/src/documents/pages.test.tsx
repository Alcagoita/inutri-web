import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LibraryPage } from './LibraryPage'
import { PatientDocuments } from './PatientDocuments'
import type { LibraryDocument } from './model'
import type { DocumentRepository } from './repository'

// Made-up documents and patients only.
const doc = (id: string, name: string, patients = 0, category: LibraryDocument['category'] = 'document'): LibraryDocument => ({
  id,
  name,
  category,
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
    upload: async (file, name, category, patientId) => {
      calls.push(['upload', file.name, name, category, patientId])
      const id = `new-${calls.length}`
      library = [...library, doc(id, name.trim(), patientId ? 1 : 0, category)]
      if (patientId) mine.add(id)
    },
    rename: async (id, name) => {
      calls.push(['rename', id, name])
    },
    setCategory: async (id, category) => {
      calls.push(['setCategory', id, category])
      library = library.map((d) => (d.id === id ? { ...d, category } : d))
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
    expect(screen.getByLabelText('Categoria')).toHaveValue('document')
    await user.click(screen.getByRole('button', { name: 'Carregar' }))
    expect(calls).toEqual([['upload', 'lista-de_compras.pdf', 'lista de compras', 'document', undefined]])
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

  it('filters the library by category', async () => {
    const user = userEvent.setup()
    const { repo, files } = fakeRepository([
      doc('a', 'Guia do prato'),
      doc('b', 'Panquecas de aveia', 0, 'recipe'),
      doc('c', 'Registo de fome', 0, 'tool'),
    ])
    render(<LibraryPage repository={repo} files={files} />)
    const chips = within(await screen.findByRole('group', { name: 'Filtrar por categoria' }))
    expect(chips.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Todos (3)',
      'Documentos de apoio (1)',
      'Receitas (1)',
      'Ferramentas (1)',
    ])
    expect(chips.getByRole('button', { name: 'Todos (3)' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(chips.getByRole('button', { name: 'Receitas (1)' }))
    const list = screen.getByRole('list', { name: 'Documentos da biblioteca' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(1)
    expect(within(list).getByText('Panquecas de aveia')).toBeInTheDocument()
    await user.click(chips.getByRole('button', { name: 'Todos (3)' }))
    expect(within(screen.getByRole('list', { name: 'Documentos da biblioteca' })).getAllByRole('listitem')).toHaveLength(3)
  })

  it('says when a category has nothing yet', async () => {
    const user = userEvent.setup()
    const { repo, files } = fakeRepository([doc('a', 'Guia do prato')])
    render(<LibraryPage repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: 'Ferramentas (0)' }))
    expect(screen.getByText('Ainda não há ferramentas na biblioteca.')).toBeInTheDocument()
  })

  it('uploads into the chosen category', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([])
    render(<LibraryPage repository={repo} files={files} />)
    await user.click(await screen.findByRole('button', { name: '+ Carregar documento' }))
    await user.upload(screen.getByLabelText(/Ficheiro/), pdf)
    await user.selectOptions(screen.getByLabelText('Categoria'), 'Receita')
    await user.click(screen.getByRole('button', { name: 'Carregar' }))
    expect(calls).toEqual([['upload', 'lista-de_compras.pdf', 'lista de compras', 'recipe', undefined]])
    expect(await screen.findByLabelText('Categoria de lista de compras')).toHaveValue('recipe')
  })

  it('changes the category of a document already in the library, saying who sees it where', async () => {
    const user = userEvent.setup()
    const { repo, calls, files } = fakeRepository([doc('b', 'Panquecas de aveia', 2)])
    render(<LibraryPage repository={repo} files={files} />)
    const select = await screen.findByLabelText('Categoria de Panquecas de aveia')
    expect(select).toHaveValue('document')
    await user.selectOptions(select, 'Receita')
    expect(calls).toEqual([['setCategory', 'b', 'recipe']])
    expect(
      await screen.findByText('"Panquecas de aveia" é agora: Receita. As 2 pacientes que o têm veem-no nas receitas da app.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Categoria de Panquecas de aveia')).toHaveValue('recipe')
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
    await user.selectOptions(screen.getByLabelText('Categoria'), 'Ferramenta')
    await user.click(screen.getByRole('button', { name: 'Carregar e dar a Gil' }))
    expect(calls).toEqual([['upload', 'lista-de_compras.pdf', 'lista de compras', 'tool', 'pat-3']])
    expect(await screen.findByRole('checkbox', { name: /lista de compras/ })).toBeChecked()
    expect(within(screen.getByRole('list', { name: 'Ferramentas' })).getByText('lista de compras')).toBeInTheDocument()
  })

  it('groups her documents by category, hers first in each group, for any app status', async () => {
    for (const status of ['no_app', 'invited', 'active', 'deactivated']) {
      const { repo, files } = fakeRepository(
        [
          doc('a', 'Guia do prato'),
          doc('b', 'Panquecas de aveia', 0, 'recipe'),
          doc('c', 'Sopa de legumes', 1, 'recipe'),
          doc('d', 'Registo de fome', 1, 'tool'),
        ],
        ['c', 'd'],
      )
      const { unmount } = render(<PatientDocuments patient={{ ...gil, status }} repository={repo} files={files} />)
      const lists = await screen.findAllByRole('list')
      expect(lists.map((l) => l.getAttribute('aria-labelledby'))).toEqual(['docs-document', 'docs-recipe', 'docs-tool'])
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'Documentos de apoio',
        'Receitas',
        'Ferramentas',
      ])
      const recipes = within(screen.getByRole('list', { name: 'Receitas' })).getAllByRole('checkbox')
      expect(recipes.map((b) => [b.closest('li')!.textContent!.split(' · ')[0], (b as HTMLInputElement).checked])).toEqual([
        ['Sopa de legumes', true],
        ['Panquecas de aveia', false],
      ])
      expect(screen.getByText(/2 documentos dados a Gil/)).toBeInTheDocument()
      unmount()
    }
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
