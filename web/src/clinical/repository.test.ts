import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseClinicalRepository } from './repository'
import type { ClinicalRecord } from './model'

// A small stand-in for the Supabase client: records table and storage calls. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}, removeError: unknown = null) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'order', 'maybeSingle']) {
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
          return { data: op === 'createSignedUrl' ? { signedUrl: 'https://eu.example/signed' } : {}, error: op === 'remove' ? removeError : null }
        }
        return { upload: record('upload'), remove: record('remove'), createSignedUrl: record('createSignedUrl') }
      },
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const record: ClinicalRecord = {
  birth_date: '1984-03-12', sex: 'female', profession: null, phone: null, height_cm: 166, doctor: null, history: null,
  usual_medication: null, allergies: null, lab_results: null, habits: null, weight_history: null, goals: 'Objetivo inventado',
  initial_weight_kg: 92.4, target_weight_kg: 80,
}

describe('supabaseClinicalRepository', () => {
  it('loads the record and attachments of one patient, height as a number', async () => {
    const { db, calls } = fakeDb({
      clinical_records: { data: { ...record, height_cm: '166.0' } },
      clinical_attachments: { data: [] },
    })
    const out = await supabaseClinicalRepository(db).load('pat-1')
    expect(out.record?.height_cm).toBe(166)
    for (const t of ['clinical_records', 'clinical_attachments'])
      expect(calls).toContainEqual({ table: t, op: 'eq', args: ['patient_id', 'pat-1'] })
  })

  it('loads the initial and target weight as numbers (INU-88)', async () => {
    const { db, calls } = fakeDb({ clinical_records: { data: { ...record, initial_weight_kg: '92.4', target_weight_kg: null } } })
    const out = await supabaseClinicalRepository(db).load('pat-1')
    expect(out.record).toMatchObject({ initial_weight_kg: 92.4, target_weight_kg: null })
    expect(String(calls.find((c) => c.table === 'clinical_records' && c.op === 'select')?.args[0])).toContain('initial_weight_kg, target_weight_kg')
  })

  it('a patient without a record yet has none', async () => {
    const { db } = fakeDb()
    expect((await supabaseClinicalRepository(db).load('pat-1')).record).toBeNull()
  })

  it('saves the name on the patient and the rest in one record per patient', async () => {
    const { db, calls } = fakeDb()
    await supabaseClinicalRepository(db).saveRecord('pat-1', 'Ana Martins', record)
    expect(calls).toContainEqual({ table: 'patients', op: 'update', args: [{ name: 'Ana Martins' }] })
    expect(calls).toContainEqual({
      table: 'clinical_records',
      op: 'upsert',
      args: [{ patient_id: 'pat-1', ...record }, { onConflict: 'patient_id' }],
    })
  })


  it('attaches a file in the patient’s folder of the private bucket, then its row', async () => {
    const { db, calls } = fakeDb()
    await supabaseClinicalRepository(db).attach('pat-1', new File(['%PDF'], 'análises.pdf', { type: 'application/pdf' }), 'Análises')
    const upload = calls.find((c) => c.op === 'upload')!
    expect(upload.table).toBe('storage:clinical')
    expect(upload.args[0]).toMatch(/^pat-1\/[0-9a-f-]{36}\.pdf$/)
    const row = calls.find((c) => c.table === 'clinical_attachments' && c.op === 'insert')!.args[0] as Record<string, string>
    expect(row).toMatchObject({ patient_id: 'pat-1', name: 'Análises', storage_path: upload.args[0] })
  })

  it('a failed row removes the uploaded file', async () => {
    const { db, calls } = fakeDb({ clinical_attachments: { error: { code: '42501' } } })
    await expect(
      supabaseClinicalRepository(db).attach('pat-1', new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }), 'A'),
    ).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
    expect(calls.some((c) => c.op === 'remove')).toBe(true)
  })

  it('removes an attachment and its file; links are short and named', async () => {
    const { db, calls } = fakeDb()
    const repo = supabaseClinicalRepository(db)
    const a = { id: 'a1', name: 'Análises', storage_path: 'pat-1/a1.pdf', created_at: '2026-12-01T10:00:00Z' }
    await repo.removeAttachment(a)
    // The file goes first, then the row.
    const removed = calls.filter((c) => c.op === 'remove' || c.op === 'delete')
    expect(removed[0]).toEqual({ table: 'storage:clinical', op: 'remove', args: [['pat-1/a1.pdf']] })
    expect(removed[1].table).toBe('clinical_attachments')
    expect(await repo.link(a)).toBe('https://eu.example/signed')
    expect(calls.at(-1)!.args).toEqual(['pat-1/a1.pdf', 60, { download: 'Análises.pdf' }])
  })

  it('keeps the row when the file cannot be removed, so she can try again', async () => {
    const { db, calls } = fakeDb({}, { statusCode: '500' })
    const repo = supabaseClinicalRepository(db)
    const a = { id: 'a1', name: 'Análises', storage_path: 'pat-1/a1.pdf', created_at: '2026-12-01T10:00:00Z' }
    await expect(repo.removeAttachment(a)).rejects.toThrow()
    expect(calls.some((c) => c.table === 'clinical_attachments' && c.op === 'delete')).toBe(false)
  })
})
