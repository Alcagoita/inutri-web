import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { attachmentPath, downloadName, fileType, type ClinicalAttachment, type ClinicalNote, type ClinicalRecord } from './model'

/**
 * The private clinical record (INU-11). The access rules allow it only to the patient's professional, with the
 * login's second step; never to the patient. Files stay in the private bucket "clinical" (Supabase, EU).
 */
export interface ClinicalRepository {
  load(patientId: string): Promise<{ record: ClinicalRecord | null; notes: ClinicalNote[]; attachments: ClinicalAttachment[] }>
  /** The name lives on the patient; the rest in her clinical record. */
  saveRecord(patientId: string, name: string, record: ClinicalRecord): Promise<void>
  addNote(patientId: string, consult_date: string, text: string): Promise<void>
  updateNote(id: string, consult_date: string, text: string): Promise<void>
  removeNote(id: string): Promise<void>
  attach(patientId: string, file: File, name: string): Promise<void>
  removeAttachment(a: ClinicalAttachment): Promise<void>
  /** A 60-second link to download the file. */
  link(a: ClinicalAttachment): Promise<string>
}

type DbError = { code?: string; message?: string; statusCode?: string }

function fail(error: DbError, doing: string): never {
  // Only the error itself goes to the console, never the record's content.
  console.error(doing, error.code ?? error.statusCode)
  if (error.code === '42501' || error.code === 'PGRST301' || error.statusCode === '403')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const BUCKET = 'clinical'

export function supabaseClinicalRepository(db: SupabaseClient): ClinicalRepository {
  return {
    async load(patientId) {
      const doing = 'carregar a ficha clínica'
      const [record, notes, attachments] = await Promise.all([
        db
          .from('clinical_records')
          .select('birth_date, sex, profession, phone, height_cm, doctor, history, usual_medication, allergies, lab_results, habits, weight_history, goals')
          .eq('patient_id', patientId)
          .maybeSingle(),
        db.from('clinical_notes').select('id, consult_date, text, created_at').eq('patient_id', patientId),
        db.from('clinical_attachments').select('id, name, storage_path, created_at').eq('patient_id', patientId).order('created_at'),
      ])
      const r = check(record, doing) as (Omit<ClinicalRecord, 'height_cm'> & { height_cm: number | string | null }) | null
      return {
        // Supabase may send numeric columns as text.
        record: r ? { ...r, height_cm: r.height_cm === null ? null : Number(r.height_cm) } : null,
        notes: check(notes, doing) as ClinicalNote[],
        attachments: check(attachments, doing) as ClinicalAttachment[],
      }
    },

    async saveRecord(patientId, name, record) {
      const doing = 'guardar a ficha'
      check(await db.from('patients').update({ name }).eq('id', patientId), doing)
      check(await db.from('clinical_records').upsert({ patient_id: patientId, ...record }, { onConflict: 'patient_id' }), doing)
    },

    async addNote(patientId, consult_date, text) {
      check(await db.from('clinical_notes').insert({ patient_id: patientId, consult_date, text: text.trim() }), 'guardar a nota')
    },

    async updateNote(id, consult_date, text) {
      check(await db.from('clinical_notes').update({ consult_date, text: text.trim() }).eq('id', id), 'guardar a nota')
    },

    async removeNote(id) {
      check(await db.from('clinical_notes').delete().eq('id', id), 'apagar a nota')
    },

    async attach(patientId, file, name) {
      const doing = 'anexar o documento'
      const id = crypto.randomUUID()
      const path = attachmentPath(patientId, id, file.name)
      // The file first: a row never points to a missing file.
      check(await db.storage.from(BUCKET).upload(path, file, { contentType: fileType(file) ?? undefined, upsert: false }), doing)
      const inserted = await db.from('clinical_attachments').insert({ id, patient_id: patientId, name: name.trim(), storage_path: path })
      if (inserted.error) {
        await db.storage.from(BUCKET).remove([path])
        fail(inserted.error, doing)
      }
    },

    async removeAttachment(a) {
      // The file first, and checked: if it cannot be removed the row stays and she can try again, so a health
      // document is never left in the bucket with nothing pointing to it.
      check(await db.storage.from(BUCKET).remove([a.storage_path]), 'retirar o anexo')
      check(await db.from('clinical_attachments').delete().eq('id', a.id), 'retirar o anexo')
    },

    async link(a) {
      return check(await db.storage.from(BUCKET).createSignedUrl(a.storage_path, 60, { download: downloadName(a) }), 'abrir o anexo')
        .signedUrl
    },
  }
}
