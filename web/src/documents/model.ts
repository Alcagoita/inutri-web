// The professional's library of support documents (INU-12, INU-61): pure rules, so they can be tested without a server.
// Each file exists once in the library; giving it to a patient links it to her. Made-up data only in tests.
import { shortDate } from '../patients/model'

/** Where the app shows a document (INU-70, INU-72): support documents, Receitas (Nutrição) or Ferramentas (Hábitos). */
export type DocumentCategory = 'document' | 'recipe' | 'tool'

/** In the order the website shows them. */
export const CATEGORIES: DocumentCategory[] = ['document', 'recipe', 'tool']

/** The name of one category on the website. */
export const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  document: 'Documento de apoio',
  recipe: 'Receita',
  tool: 'Ferramenta',
}

/** The heading of a group of documents. */
export const CATEGORY_GROUP: Record<DocumentCategory, string> = {
  document: 'Documentos de apoio',
  recipe: 'Receitas',
  tool: 'Ferramentas',
}

export const DEFAULT_CATEGORY: DocumentCategory = 'document'

export function isCategory(value: unknown): value is DocumentCategory {
  return typeof value === 'string' && (CATEGORIES as string[]).includes(value)
}

export interface LibraryDocument {
  id: string
  name: string
  category: DocumentCategory
  storage_path: string
  uploaded_at: string
  /** Set when the file is replaced: the app shows it as "Atualizado". */
  updated_at: string | null
  /** How many patients have it. */
  patients: number
}

/** PDF, guides and tools: PDF and images, up to 10 MB. */
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'
export const MAX_BYTES = 10 * 1024 * 1024
const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

export function extension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

/** The content type of an accepted file, or null. */
export function fileType(file: Pick<File, 'name' | 'type'>): string | null {
  const byName = TYPES[extension(file.name)]
  if (byName) return byName
  return Object.values(TYPES).includes(file.type) ? file.type : null
}

/** Null when the file can be uploaded, else what is wrong. */
export function checkFile(file: Pick<File, 'name' | 'type' | 'size'> | null): string | null {
  if (!file) return 'Escolha um ficheiro.'
  if (!fileType(file)) return 'Só PDF ou imagens (PNG, JPG).'
  if (file.size === 0) return 'O ficheiro está vazio.'
  if (file.size > MAX_BYTES) return 'O ficheiro tem mais de 10 MB.'
  return null
}

export function checkName(name: string): string | null {
  if (!name.trim()) return 'Dê um nome ao documento.'
  if (name.trim().length > 120) return 'Nome com mais de 120 caracteres.'
  return null
}

/** A name from the file: "guia-prato_equilibrado.pdf" → "guia prato equilibrado". */
export function nameFromFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  const base = dot > 0 ? fileName.slice(0, dot) : fileName
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Where a file lives in the bucket: the professional's own folder (the storage rules allow only that), then the
 * document id and a plain version of the file name. A replaced file gets a new path, so nothing serves the old one.
 */
export function storagePath(professionalId: string, documentId: string, fileName: string, version = 1): string {
  const ext = extension(fileName) || 'pdf'
  const base =
    nameFromFile(fileName)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'documento'
  return `${professionalId}/${documentId}-v${version}-${base}.${ext}`
}

/** The version number of a stored path ("…-v2-…"), 1 when there is none. */
export function pathVersion(path: string): number {
  const match = /-v(\d+)-/.exec(path.slice(path.lastIndexOf('/') + 1))
  return match ? Number(match[1]) : 1
}

/** The name a downloaded file gets: the document name with the file's extension. */
export function downloadName(doc: Pick<LibraryDocument, 'name' | 'storage_path'>): string {
  const ext = extension(doc.storage_path)
  const clean = doc.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'documento'
  return ext ? `${clean}.${ext}` : clean
}

function lisbonDay(at: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(at))
}

/** "Carregado a 2 dez 2026" or "Atualizado a 4 dez 2026". */
export function dateLabel(doc: Pick<LibraryDocument, 'uploaded_at' | 'updated_at'>): string {
  return doc.updated_at
    ? `Atualizado a ${shortDate(lisbonDay(doc.updated_at), true)}`
    : `Carregado a ${shortDate(lisbonDay(doc.uploaded_at), true)}`
}

/** "Ainda não foi dado a nenhuma paciente", "Dado a 1 paciente", "Dado a 3 pacientes". */
export function patientsLabel(count: number): string {
  if (count === 0) return 'Ainda não foi dado a nenhuma paciente'
  return `Dado a ${count} ${count === 1 ? 'paciente' : 'pacientes'}`
}

/** What removing a document from the library does, said before she confirms. */
export function removeWarning(doc: Pick<LibraryDocument, 'name' | 'patients'>): string {
  if (doc.patients === 0) return `Retirar "${doc.name}" da biblioteca? O ficheiro é apagado.`
  const who = doc.patients === 1 ? '1 paciente tem' : `${doc.patients} pacientes têm`
  return `${who} "${doc.name}". Ao retirá-lo da biblioteca, deixa de estar disponível para ${doc.patients === 1 ? 'ela' : 'elas'} e o ficheiro é apagado.`
}

/** Alphabetical, the way she looks for them. */
export function sortDocuments(docs: LibraryDocument[]): LibraryDocument[] {
  return [...docs].sort((a, b) => a.name.localeCompare(b.name, 'pt'))
}

/** The patient's documents first, then the rest of the library; each part alphabetical. */
export function forPatient(docs: LibraryDocument[], given: Set<string>): LibraryDocument[] {
  const sorted = sortDocuments(docs)
  return [...sorted.filter((d) => given.has(d.id)), ...sorted.filter((d) => !given.has(d.id))]
}

/** The library filter: every document, or one category. */
export type CategoryFilter = DocumentCategory | 'all'

export function filterByCategory<T extends Pick<LibraryDocument, 'category'>>(docs: T[], filter: CategoryFilter): T[] {
  return filter === 'all' ? docs : docs.filter((d) => d.category === filter)
}

/** How many documents each filter shows. */
export function countByCategory(docs: Pick<LibraryDocument, 'category'>[]): Record<CategoryFilter, number> {
  const counts: Record<CategoryFilter, number> = { all: docs.length, document: 0, recipe: 0, tool: 0 }
  for (const d of docs) counts[d.category] += 1
  return counts
}

/** The documents in category order (support documents, recipes, tools), each group keeping the order it was given; empty groups left out. */
export function groupByCategory<T extends Pick<LibraryDocument, 'category'>>(
  docs: T[],
): { category: DocumentCategory; title: string; docs: T[] }[] {
  return CATEGORIES.map((category) => ({ category, title: CATEGORY_GROUP[category], docs: docs.filter((d) => d.category === category) })).filter(
    (g) => g.docs.length > 0,
  )
}

/** What changing a document's category does, said once it is done. */
export function categoryChanged(doc: Pick<LibraryDocument, 'name' | 'patients'>, category: DocumentCategory): string {
  const where = { document: 'nos documentos de apoio', recipe: 'nas receitas', tool: 'nas ferramentas' }[category]
  const done = `"${doc.name}" é agora: ${CATEGORY_LABEL[category]}.`
  if (doc.patients === 0) return done
  return `${done} ${doc.patients === 1 ? 'A paciente que o tem vê-o' : `As ${doc.patients} pacientes que o têm veem-no`} ${where} da app.`
}
