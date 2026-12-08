import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { downloadName, fileType, pathVersion, storagePath, type DocumentCategory, type LibraryDocument } from './model'

/** The library (INU-12) and the documents each patient gets. Files stay in the bucket "documents" (Supabase, EU). */
export interface DocumentRepository {
  /** The professional's library, with how many patients have each document. */
  list(): Promise<LibraryDocument[]>
  /** Ids of the library documents given to a patient. */
  given(patientId: string): Promise<Set<string>>
  /** Uploads a new document in a category; with `patientId`, it is given to her at once. */
  upload(file: File, name: string, category: DocumentCategory, patientId?: string): Promise<void>
  rename(id: string, name: string): Promise<void>
  /** Changes where the app shows it, for every patient who has it. Does not mark it "Atualizado". */
  setCategory(id: string, category: DocumentCategory): Promise<void>
  /** A new file for the same document: every patient who has it gets it ("Atualizado" in the app). */
  replace(doc: LibraryDocument, file: File): Promise<void>
  /** Removes it from the library, from every patient who has it, and deletes the file. */
  remove(doc: LibraryDocument): Promise<void>
  give(patientId: string, documentId: string, on: boolean): Promise<void>
  /** A short-lived link to the file, to download (with its name) or to print. */
  link(doc: LibraryDocument, download: boolean): Promise<string>
}

type DbError = { code?: string; message?: string; statusCode?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301' || error.statusCode === '403')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const BUCKET = 'documents'

type Row = Omit<LibraryDocument, 'patients'> & { patient_documents: { count: number }[] }

export function supabaseDocumentRepository(db: SupabaseClient): DocumentRepository {
  async function professionalId(doing: string): Promise<string> {
    const { data, error } = await db.auth.getUser()
    if (error || !data.user) fail(error ?? { code: '42501' }, doing)
    return data.user.id
  }

  async function store(path: string, file: File, doing: string) {
    check(await db.storage.from(BUCKET).upload(path, file, { contentType: fileType(file) ?? undefined, upsert: false }), doing)
  }

  return {
    async list() {
      const rows = check(
        await db.from('library_documents').select('id, name, category, storage_path, uploaded_at, updated_at, patient_documents(count)'),
        'carregar a biblioteca',
      ) as Row[]
      return rows.map(({ patient_documents, ...d }) => ({ ...d, patients: patient_documents[0]?.count ?? 0 }))
    },

    async given(patientId) {
      const rows = check(
        await db.from('patient_documents').select('library_document_id').eq('patient_id', patientId),
        'carregar os documentos da paciente',
      ) as { library_document_id: string }[]
      return new Set(rows.map((r) => r.library_document_id))
    },

    async upload(file, name, category, patientId) {
      const doing = 'carregar o documento'
      const owner = await professionalId(doing)
      const id = crypto.randomUUID()
      const path = storagePath(owner, id, file.name)
      // The file first: a row never points to a missing file.
      await store(path, file, doing)
      const inserted = await db.from('library_documents').insert({ id, professional_id: owner, name: name.trim(), category, storage_path: path })
      if (inserted.error) {
        await db.storage.from(BUCKET).remove([path])
        fail(inserted.error, doing)
      }
      if (patientId) check(await db.from('patient_documents').insert({ patient_id: patientId, library_document_id: id }), doing)
    },

    async rename(id, name) {
      check(await db.from('library_documents').update({ name: name.trim() }).eq('id', id), 'mudar o nome')
    },

    async setCategory(id, category) {
      // Only the category: updated_at stays, so the app does not show it as "Atualizado".
      check(await db.from('library_documents').update({ category }).eq('id', id), 'mudar a categoria')
    },

    async replace(doc, file) {
      const doing = 'trocar o ficheiro'
      const owner = await professionalId(doing)
      const path = storagePath(owner, doc.id, file.name, pathVersion(doc.storage_path) + 1)
      await store(path, file, doing)
      const updated = await db
        .from('library_documents')
        .update({ storage_path: path, updated_at: new Date().toISOString() })
        .eq('id', doc.id)
      if (updated.error) {
        await db.storage.from(BUCKET).remove([path])
        fail(updated.error, doing)
      }
      // The old file is no longer used. If removing it fails, nothing points to it.
      await db.storage.from(BUCKET).remove([doc.storage_path])
    },

    async remove(doc) {
      // Deleting the row also removes it from every patient (on delete cascade).
      check(await db.from('library_documents').delete().eq('id', doc.id), 'retirar o documento')
      await db.storage.from(BUCKET).remove([doc.storage_path])
    },

    async give(patientId, documentId, on) {
      if (on)
        check(await db.from('patient_documents').insert({ patient_id: patientId, library_document_id: documentId }), 'dar o documento')
      else
        check(
          await db.from('patient_documents').delete().eq('patient_id', patientId).eq('library_document_id', documentId),
          'retirar o documento à paciente',
        )
    },

    async link(doc, download) {
      const answer = await db.storage
        .from(BUCKET)
        .createSignedUrl(doc.storage_path, 60, download ? { download: downloadName(doc) } : undefined)
      return check(answer, 'abrir o documento').signedUrl
    },
  }
}
