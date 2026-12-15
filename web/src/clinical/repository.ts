import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { attachmentPath, downloadName, fileType, type ClinicalAttachment, type ClinicalRecord } from './model'
import type { AnamnesisSection, MealsPlan, SectionKey, UsualDayMeal } from './anamnesis'

export interface ClinicalData {
  record: ClinicalRecord | null
  attachments: ClinicalAttachment[]
  /** Only the sections written so far: a missing one is blank (INU-102). */
  sections: AnamnesisSection[]
  /** The usual food day, in the order of the day. */
  meals: UsualDayMeal[]
}

/**
 * The private clinical record (INU-11). The access rules allow it only to the patient's professional, with the
 * login's second step; never to the patient. Files stay in the private bucket "clinical" (Supabase, EU).
 */
export interface ClinicalRepository {
  load(patientId: string): Promise<ClinicalData>
  /** The name lives on the patient; the rest in her clinical record. */
  saveRecord(patientId: string, name: string, record: ClinicalRecord): Promise<void>
  attach(patientId: string, file: File, name: string): Promise<void>
  removeAttachment(a: ClinicalAttachment): Promise<void>
  /** A 60-second link to download the file. */
  link(a: ClinicalAttachment): Promise<string>
  /** Writes one anamnesis section. The database stamps the date and who changed it. */
  saveSection(patientId: string, section: SectionKey, content: Record<string, string>): Promise<void>
  /** The usual food day: the meals taken out, changed and added. */
  saveMeals(patientId: string, plan: MealsPlan): Promise<void>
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
      const [record, attachments, sections, meals] = await Promise.all([
        db
          .from('clinical_records')
          .select('birth_date, sex, profession, phone, height_cm, doctor, initial_weight_kg, target_weight_kg')
          .eq('patient_id', patientId)
          .maybeSingle(),
        db.from('clinical_attachments').select('id, name, storage_path, created_at').eq('patient_id', patientId).order('created_at'),
        db.from('anamnesis_sections').select('section, content, updated_at, updated_by, patient_filled_at').eq('patient_id', patientId),
        db
          .from('usual_day_meals')
          .select('id, position, name, time, place, foods, drinks, filled_by, updated_at')
          .eq('patient_id', patientId)
          .order('position'),
      ])
      type Numeric = 'height_cm' | 'initial_weight_kg' | 'target_weight_kg'
      const r = check(record, doing) as (Omit<ClinicalRecord, Numeric> & Record<Numeric, number | string | null>) | null
      // Supabase may send numeric columns as text.
      const num = (v: number | string | null) => (v === null || v === undefined ? null : Number(v))
      return {
        record: r
          ? { ...r, height_cm: num(r.height_cm), initial_weight_kg: num(r.initial_weight_kg), target_weight_kg: num(r.target_weight_kg) }
          : null,
        attachments: check(attachments, doing) as ClinicalAttachment[],
        sections: (check(sections, doing) as AnamnesisSection[] | null) ?? [],
        meals: (check(meals, doing) as UsualDayMeal[] | null) ?? [],
      }
    },

    async saveRecord(patientId, name, record) {
      const doing = 'guardar a ficha'
      check(await db.from('patients').update({ name }).eq('id', patientId), doing)
      check(await db.from('clinical_records').upsert({ patient_id: patientId, ...record }, { onConflict: 'patient_id' }), doing)
    },

    async saveSection(patientId, section, content) {
      check(
        await db.from('anamnesis_sections').upsert({ patient_id: patientId, section, content }, { onConflict: 'patient_id,section' }),
        'guardar a secção',
      )
    },

    async saveMeals(patientId, plan) {
      const doing = 'guardar o dia alimentar'
      if (plan.remove.length) check(await db.from('usual_day_meals').delete().eq('patient_id', patientId).in('id', plan.remove), doing)
      const added = []
      for (const { id, ...meal } of plan.save) {
        if (id) check(await db.from('usual_day_meals').update(meal).eq('id', id).eq('patient_id', patientId), doing)
        else added.push({ patient_id: patientId, ...meal })
      }
      if (added.length) check(await db.from('usual_day_meals').insert(added), doing)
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
