import {
  checkFile,
  checkName,
  dateLabel,
  downloadName,
  fileType,
  forPatient,
  nameFromFile,
  pathVersion,
  patientsLabel,
  removeWarning,
  sortDocuments,
  storagePath,
  type LibraryDocument,
} from './model'

// Made-up documents only.
const doc = (id: string, name: string, patients = 0): LibraryDocument => ({
  id,
  name,
  storage_path: `prof/${id}-v1-x.pdf`,
  uploaded_at: '2026-12-02T10:00:00Z',
  updated_at: null,
  patients,
})

describe('files', () => {
  it('accepts PDF and images up to 10 MB', () => {
    expect(checkFile({ name: 'guia.pdf', type: 'application/pdf', size: 2000 })).toBeNull()
    expect(checkFile({ name: 'prato.JPG', type: '', size: 2000 })).toBeNull()
    expect(checkFile(null)).toBe('Escolha um ficheiro.')
    expect(checkFile({ name: 'notas.docx', type: 'application/msword', size: 2000 })).toBe('Só PDF ou imagens (PNG, JPG).')
    expect(checkFile({ name: 'vazio.pdf', type: 'application/pdf', size: 0 })).toBe('O ficheiro está vazio.')
    expect(checkFile({ name: 'grande.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 })).toBe('O ficheiro tem mais de 10 MB.')
  })

  it('knows the content type from the name, else from the browser', () => {
    expect(fileType({ name: 'a.jpeg', type: '' })).toBe('image/jpeg')
    expect(fileType({ name: 'sem-extensao', type: 'application/pdf' })).toBe('application/pdf')
    expect(fileType({ name: 'a.txt', type: 'text/plain' })).toBeNull()
  })

  it('names a document from its file', () => {
    expect(nameFromFile('guia-prato_equilibrado.pdf')).toBe('guia prato equilibrado')
    expect(nameFromFile('Lista de compras.PDF')).toBe('Lista de compras')
  })

  it('a name is required and short', () => {
    expect(checkName('  ')).toBe('Dê um nome ao documento.')
    expect(checkName('x'.repeat(121))).toBe('Nome com mais de 120 caracteres.')
    expect(checkName('Guia do prato')).toBeNull()
  })
})

describe('storage paths', () => {
  it('lives in the professional’s folder, with the document id, a version and a plain name', () => {
    expect(storagePath('prof-1', 'doc-1', 'Guia do Prato Equilibrado (2026).PDF')).toBe('prof-1/doc-1-v1-guia-do-prato-equilibrado-2026.pdf')
    expect(storagePath('prof-1', 'doc-1', 'Ação ç.png', 3)).toBe('prof-1/doc-1-v3-acao-c.png')
    expect(storagePath('prof-1', 'doc-1', '***.pdf')).toBe('prof-1/doc-1-v1-documento.pdf')
  })

  it('reads the version back, so a replaced file gets the next one', () => {
    expect(pathVersion('prof-1/doc-1-v3-acao-c.png')).toBe(3)
    expect(pathVersion('prof-1/old-name.pdf')).toBe(1)
  })

  it('a download is named after the document, with the file’s extension', () => {
    expect(downloadName({ name: 'Guia: o prato', storage_path: 'p/d-v1-guia.pdf' })).toBe('Guia  o prato.pdf')
    expect(downloadName({ name: 'Registo', storage_path: 'p/d-v2-registo.png' })).toBe('Registo.png')
  })
})

describe('labels', () => {
  it('says when it was uploaded or last replaced, in Lisbon', () => {
    expect(dateLabel({ uploaded_at: '2026-12-02T10:00:00Z', updated_at: null })).toBe('Carregado a 2 dez 2026')
    expect(dateLabel({ uploaded_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-03T23:30:00Z' })).toBe('Atualizado a 3 dez 2026')
  })

  it('counts the patients who have it', () => {
    expect(patientsLabel(0)).toBe('Ainda não foi dado a nenhuma paciente')
    expect(patientsLabel(1)).toBe('Dado a 1 paciente')
    expect(patientsLabel(4)).toBe('Dado a 4 pacientes')
  })

  it('warns how many patients lose it before removing it', () => {
    expect(removeWarning(doc('a', 'Guia', 0))).toBe('Retirar "Guia" da biblioteca? O ficheiro é apagado.')
    expect(removeWarning(doc('a', 'Guia', 1))).toBe(
      '1 paciente tem "Guia". Ao retirá-lo da biblioteca, deixa de estar disponível para ela e o ficheiro é apagado.',
    )
    expect(removeWarning(doc('a', 'Guia', 3))).toBe(
      '3 pacientes têm "Guia". Ao retirá-lo da biblioteca, deixa de estar disponível para elas e o ficheiro é apagado.',
    )
  })
})

describe('order', () => {
  const docs = [doc('1', 'Registo de fome'), doc('2', 'água e hidratação'), doc('3', 'Lista de compras')]

  it('alphabetical, the Portuguese way', () => {
    expect(sortDocuments(docs).map((d) => d.id)).toEqual(['2', '3', '1'])
  })

  it('on a patient’s page, hers first', () => {
    expect(forPatient(docs, new Set(['1'])).map((d) => d.id)).toEqual(['1', '2', '3'])
  })
})
