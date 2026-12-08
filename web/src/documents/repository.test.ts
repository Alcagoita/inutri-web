import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseDocumentRepository } from './repository'
import type { LibraryDocument } from './model'

// A small stand-in for the Supabase client: records table and storage calls. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}, storageError: unknown = null) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'prof-1' } }, error: null }) },
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'delete', 'eq']) {
        chain[op] = (...args: unknown[]) => {
          calls.push({ table, op, args })
          return chain
        }
      }
      chain.then = (resolve: (v: unknown) => void) =>
        resolve({ data: answers[table]?.data ?? null, error: answers[table]?.error ?? null })
      return chain
    },
    storage: {
      from(bucket: string) {
        const record = (op: string) => async (...args: unknown[]) => {
          calls.push({ table: `storage:${bucket}`, op, args })
          return { data: op === 'createSignedUrl' ? { signedUrl: 'https://eu.example/signed' } : {}, error: op === 'upload' ? storageError : null }
        }
        return { upload: record('upload'), remove: record('remove'), createSignedUrl: record('createSignedUrl') }
      },
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const pdf = new File(['%PDF-1.4'], 'Guia do Prato.pdf', { type: 'application/pdf' })
const guide: LibraryDocument = {
  id: 'doc-1',
  name: 'Guia do prato',
  category: 'document',
  storage_path: 'prof-1/doc-1-v1-guia-do-prato.pdf',
  uploaded_at: '2026-12-02T10:00:00Z',
  updated_at: null,
  patients: 2,
}

describe('supabaseDocumentRepository', () => {
  it('lists the library with how many patients have each document', async () => {
    const { db } = fakeDb({
      library_documents: { data: [{ ...guide, patients: undefined, patient_documents: [{ count: 3 }] }] },
    })
    const [d] = await supabaseDocumentRepository(db).list()
    expect(d.patients).toBe(3)
    expect(d.category).toBe('document')
    expect(d).not.toHaveProperty('patient_documents')
  })

  it('reads the category with each document', async () => {
    const { db, calls } = fakeDb({ library_documents: { data: [] } })
    await supabaseDocumentRepository(db).list()
    expect(String(calls.find((c) => c.op === 'select')!.args[0])).toContain('category')
  })

  it('reads which documents a patient has', async () => {
    const { db, calls } = fakeDb({ patient_documents: { data: [{ library_document_id: 'doc-1' }] } })
    expect(await supabaseDocumentRepository(db).given('pat-1')).toEqual(new Set(['doc-1']))
    expect(calls).toContainEqual({ table: 'patient_documents', op: 'eq', args: ['patient_id', 'pat-1'] })
  })

  it('uploads the file into her folder, then the library row, then gives it to the patient', async () => {
    const { db, calls } = fakeDb()
    await supabaseDocumentRepository(db).upload(pdf, ' Guia do prato ', 'recipe', 'pat-1')
    const upload = calls.find((c) => c.op === 'upload')!
    expect(upload.table).toBe('storage:documents')
    expect(upload.args[0]).toMatch(/^prof-1\/[0-9a-f-]{36}-v1-guia-do-prato\.pdf$/)
    expect(upload.args[2]).toEqual({ contentType: 'application/pdf', upsert: false })
    const row = calls.find((c) => c.table === 'library_documents' && c.op === 'insert')!.args[0] as Record<string, string>
    expect(row).toMatchObject({ professional_id: 'prof-1', name: 'Guia do prato', category: 'recipe', storage_path: upload.args[0] })
    expect(calls.find((c) => c.table === 'patient_documents' && c.op === 'insert')!.args[0]).toEqual({
      patient_id: 'pat-1',
      library_document_id: row.id,
    })
    expect(calls.indexOf(upload)).toBeLessThan(calls.findIndex((c) => c.table === 'library_documents'))
  })

  it('a failed row removes the uploaded file', async () => {
    const { db, calls } = fakeDb({ library_documents: { error: { code: '42501', message: 'denied' } } })
    await expect(supabaseDocumentRepository(db).upload(pdf, 'Guia', 'document')).rejects.toThrow('A sessão terminou')
    expect(calls.some((c) => c.op === 'remove')).toBe(true)
  })

  it('a failed upload stops before the row', async () => {
    const { db, calls } = fakeDb({}, { statusCode: '500', message: 'boom' })
    await expect(supabaseDocumentRepository(db).upload(pdf, 'Guia', 'document')).rejects.toThrow('Não foi possível carregar o documento.')
    expect(calls.some((c) => c.table === 'library_documents')).toBe(false)
  })

  it('replacing uploads the next version, points the row to it, marks it updated, then deletes the old file', async () => {
    const { db, calls } = fakeDb()
    await supabaseDocumentRepository(db).replace(guide, pdf)
    expect(calls.find((c) => c.op === 'upload')!.args[0]).toBe('prof-1/doc-1-v2-guia-do-prato.pdf')
    const update = calls.find((c) => c.table === 'library_documents' && c.op === 'update')!.args[0] as Record<string, string>
    expect(update.storage_path).toBe('prof-1/doc-1-v2-guia-do-prato.pdf')
    expect(typeof update.updated_at).toBe('string')
    expect(calls.at(-1)).toEqual({ table: 'storage:documents', op: 'remove', args: [['prof-1/doc-1-v1-guia-do-prato.pdf']] })
  })

  it('changing the category updates only the category, never updated_at', async () => {
    const { db, calls } = fakeDb()
    await supabaseDocumentRepository(db).setCategory('doc-1', 'tool')
    expect(calls).toEqual([
      { table: 'library_documents', op: 'update', args: [{ category: 'tool' }] },
      { table: 'library_documents', op: 'eq', args: ['id', 'doc-1'] },
    ])
  })

  it('a refused category change says the session ended', async () => {
    const { db } = fakeDb({ library_documents: { error: { code: '42501', message: 'denied' } } })
    await expect(supabaseDocumentRepository(db).setCategory('doc-1', 'recipe')).rejects.toThrow('A sessão terminou')
  })

  it('removing deletes the row (and so every patient’s link), then the file', async () => {
    const { db, calls } = fakeDb()
    await supabaseDocumentRepository(db).remove(guide)
    expect(calls[0]).toEqual({ table: 'library_documents', op: 'delete', args: [] })
    expect(calls.at(-1)).toEqual({ table: 'storage:documents', op: 'remove', args: [[guide.storage_path]] })
  })

  it('gives and takes back a document', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseDocumentRepository(db)
    await repo.give('pat-1', 'doc-1', true)
    await repo.give('pat-1', 'doc-1', false)
    expect(calls).toContainEqual({ table: 'patient_documents', op: 'insert', args: [{ patient_id: 'pat-1', library_document_id: 'doc-1' }] })
    expect(calls).toContainEqual({ table: 'patient_documents', op: 'eq', args: ['library_document_id', 'doc-1'] })
  })

  it('makes short links, named for a download', async () => {
    const { db, calls } = fakeDb()
    expect(await supabaseDocumentRepository(db).link(guide, true)).toBe('https://eu.example/signed')
    expect(calls.at(-1)!.args).toEqual([guide.storage_path, 60, { download: 'Guia do prato.pdf' }])
  })
})
