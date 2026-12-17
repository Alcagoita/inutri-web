import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseClinicalRepository } from './repository'
import type { ClinicalRecord } from './model'

// A small stand-in for the Supabase client: records table and storage calls. Made-up data only.
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown }> = {}, removeError: unknown = null) {
  const calls: { table: string; op: string; args: unknown[] }[] = []
  const db = {
    from(table: string) {
      const chain: Record<string, unknown> = {}
      for (const op of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'order', 'maybeSingle']) {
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
  birth_date: '1984-03-12', sex: 'female', profession: null, phone: null, height_cm: 166, doctor: null, initial_weight_kg: 92.4, target_weight_kg: 80,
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

  it('a patient without a record yet has none, and a blank anamnesis', async () => {
    const { db } = fakeDb()
    expect(await supabaseClinicalRepository(db).load('pat-1')).toMatchObject({ record: null, sections: [], meals: [] })
  })

  it('loads the anamnesis sections and the usual day of one patient, meals in the order of the day (INU-102)', async () => {
    const section = { section: 'allergies', content: { allergies: 'Marisco' }, updated_at: '2026-12-10T10:00:00Z', updated_by: 'patient', patient_filled_at: '2026-12-10T10:00:00Z' }
    const { db, calls } = fakeDb({ anamnesis_sections: { data: [section] }, usual_day_meals: { data: [] } })
    const out = await supabaseClinicalRepository(db).load('pat-1')
    expect(out.sections).toEqual([section])
    for (const t of ['anamnesis_sections', 'usual_day_meals'])
      expect(calls).toContainEqual({ table: t, op: 'eq', args: ['patient_id', 'pat-1'] })
    expect(calls).toContainEqual({ table: 'usual_day_meals', op: 'order', args: ['position'] })
  })

  it('saves one section per patient; the database stamps who and when (INU-102)', async () => {
    const { db, calls } = fakeDb()
    await supabaseClinicalRepository(db).saveSection('pat-1', 'allergies', { allergies: 'Marisco' })
    expect(calls).toEqual([
      {
        table: 'anamnesis_sections',
        op: 'upsert',
        args: [{ patient_id: 'pat-1', section: 'allergies', content: { allergies: 'Marisco' } }, { onConflict: 'patient_id,section' }],
      },
    ])
  })

  it('saves the usual day: removes, then changes, then adds the meals of the patient (INU-102)', async () => {
    const { db, calls } = fakeDb()
    await supabaseClinicalRepository(db).saveMeals('pat-1', {
      save: [
        { id: 'm1', position: 1, name: 'Pequeno-almoço', time: '08:00', place: null, foods: 'Iogurte', drinks: null },
        { position: 2, name: 'Almoço', time: null, place: 'Trabalho', foods: null, drinks: 'Água' },
      ],
      remove: ['m2'],
    })
    const writes = calls.filter((c) => ['delete', 'update', 'insert'].includes(c.op)).map((c) => c.op)
    expect(writes).toEqual(['delete', 'update', 'insert'])
    expect(calls).toContainEqual({ table: 'usual_day_meals', op: 'in', args: ['id', ['m2']] })
    expect(calls).toContainEqual({
      table: 'usual_day_meals',
      op: 'update',
      args: [{ position: 1, name: 'Pequeno-almoço', time: '08:00', place: null, foods: 'Iogurte', drinks: null }],
    })
    expect(calls).toContainEqual({ table: 'usual_day_meals', op: 'eq', args: ['id', 'm1'] })
    expect(calls).toContainEqual({
      table: 'usual_day_meals',
      op: 'insert',
      args: [[{ patient_id: 'pat-1', position: 2, name: 'Almoço', time: null, place: 'Trabalho', foods: null, drinks: 'Água' }]],
    })
  })

  it('a failed meal is reported without its content', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db } = fakeDb({ usual_day_meals: { error: { code: '23514' } } })
    await expect(
      supabaseClinicalRepository(db).saveMeals('pat-1', { save: [{ position: 1, name: 'Jantar', time: null, place: null, foods: 'Sopa', drinks: null }], remove: [] }),
    ).rejects.toThrow('Não foi possível guardar o dia alimentar. Tente outra vez.')
    expect(JSON.stringify(error.mock.calls)).not.toContain('Sopa')
    error.mockRestore()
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
