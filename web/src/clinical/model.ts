// The private clinical record (INU-11): pure rules, so they can be tested without a server. Made-up data only in tests.
// Health data (GDPR special category): only the patient's professional sees it, it stays on the EU server, and it
// never reaches the app. Works for every app status, "Sem app" included (INU-48).
import { shortDate } from '../patients/model'

/** Used only by the nutrition-needs formulas and the waist risk (INU-76). */
export type Sex = 'female' | 'male'

export const SEX_LABEL: Record<Sex, string> = { female: 'Feminino', male: 'Masculino' }

export interface ClinicalRecord {
  birth_date: string | null
  /** Optional (INU-77). */
  sex: Sex | null
  profession: string | null
  phone: string | null
  height_cm: number | null
  doctor: string | null
  history: string | null
  usual_medication: string | null
  allergies: string | null
  lab_results: string | null
  habits: string | null
  weight_history: string | null
  goals: string | null
}

export interface ClinicalNote {
  id: string
  consult_date: string
  text: string
  created_at: string
}

export interface ClinicalAttachment {
  id: string
  name: string
  storage_path: string
  created_at: string
}

// ---------------------------------------------------------------------------
// The record form
// ---------------------------------------------------------------------------

export const TEXT_FIELDS = [
  { key: 'history', label: 'Antecedentes e diagnósticos', rows: 3 },
  { key: 'usual_medication', label: 'Medicação habitual', rows: 3 },
  { key: 'allergies', label: 'Alergias e intolerâncias', rows: 2 },
  { key: 'lab_results', label: 'Análises recentes', rows: 2 },
  { key: 'habits', label: 'Hábitos (sono, atividade, álcool, tabaco)', rows: 3 },
  { key: 'weight_history', label: 'História do peso', rows: 3 },
  { key: 'goals', label: 'Objetivos', rows: 3 },
] as const

type TextKey = (typeof TEXT_FIELDS)[number]['key']

export type RecordForm = { name: string; birth_date: string; sex: '' | Sex; profession: string; phone: string; height_cm: string; doctor: string } & Record<
  TextKey,
  string
>

export type RecordErrors = Partial<Record<keyof RecordForm, string>>

const typed = (n: number) => String(n).replace('.', ',')

export function recordToForm(name: string, record: ClinicalRecord | null): RecordForm {
  const r = record
  return {
    name,
    birth_date: r?.birth_date ?? '',
    sex: r?.sex ?? '',
    profession: r?.profession ?? '',
    phone: r?.phone ?? '',
    height_cm: r?.height_cm != null ? typed(r.height_cm) : '',
    doctor: r?.doctor ?? '',
    history: r?.history ?? '',
    usual_medication: r?.usual_medication ?? '',
    allergies: r?.allergies ?? '',
    lab_results: r?.lab_results ?? '',
    habits: r?.habits ?? '',
    weight_history: r?.weight_history ?? '',
    goals: r?.goals ?? '',
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const blank = (t: string) => t.trim() || null

/**
 * Checks the record: the name is required; everything else is optional. A birth date is in the past, a height is in
 * centimetres (50 to 250, one decimal), a phone has digits, spaces, "+", "(", ")" or "-".
 */
export function validateRecord(form: RecordForm, today: string): { name: string; record: ClinicalRecord } | { errors: RecordErrors } {
  const errors: RecordErrors = {}
  if (!form.name.trim()) errors.name = 'Escreva o nome.'
  if (form.birth_date) {
    if (!DATE.test(form.birth_date)) errors.birth_date = 'Data inválida.'
    else if (form.birth_date >= today || form.birth_date < '1900-01-01') errors.birth_date = 'A data de nascimento tem de ser no passado.'
  }
  let height: number | null = null
  if (form.height_cm.trim()) {
    const t = form.height_cm.trim().replace(',', '.')
    height = /^\d{2,3}(\.\d)?$/.test(t) ? Number(t) : null
    if (height === null || height < 50 || height > 250) errors.height_cm = 'Altura em centímetros, entre 50 e 250 (por exemplo 166).'
  }
  if (form.phone.trim() && !/^[+\d\s()-]{6,20}$/.test(form.phone.trim())) errors.phone = 'Só números, espaços e + ( ) -.'
  if (Object.keys(errors).length) return { errors }
  const record: ClinicalRecord = {
    birth_date: form.birth_date || null,
    sex: form.sex || null,
    profession: blank(form.profession),
    phone: blank(form.phone),
    height_cm: height,
    doctor: blank(form.doctor),
    history: blank(form.history),
    usual_medication: blank(form.usual_medication),
    allergies: blank(form.allergies),
    lab_results: blank(form.lab_results),
    habits: blank(form.habits),
    weight_history: blank(form.weight_history),
    goals: blank(form.goals),
  }
  return { name: form.name.trim(), record }
}

/** Whole years on `today`, or null. */
export function age(birthDate: string | null, today: string): number | null {
  if (!birthDate || !DATE.test(birthDate)) return null
  const [y, m, d] = birthDate.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0)
}

// ---------------------------------------------------------------------------
// Consult notes
// ---------------------------------------------------------------------------

/** Newest first; on the same day, the last written first. */
export function sortNotes(notes: ClinicalNote[]): ClinicalNote[] {
  return [...notes].sort((a, b) => b.consult_date.localeCompare(a.consult_date) || b.created_at.localeCompare(a.created_at))
}

/** The first note comes with the date of her first consult; later ones with today. */
export function noteDefaultDate(notes: ClinicalNote[], firstConsult: string, today: string): string {
  return notes.length === 0 ? firstConsult : today
}

/** "16 nov 2026", or "1 set 2026 · primeira consulta". */
export function noteLabel(note: Pick<ClinicalNote, 'consult_date'>, firstConsult: string): string {
  const day = shortDate(note.consult_date, true)
  return note.consult_date === firstConsult ? `${day} · primeira consulta` : day
}

export function validateNote(date: string, text: string, today: string): Partial<Record<'date' | 'text', string>> {
  const errors: Partial<Record<'date' | 'text', string>> = {}
  if (!DATE.test(date)) errors.date = 'Escreva a data da consulta.'
  else if (date > today) errors.date = 'A data não pode ser depois de hoje.'
  if (!text.trim()) errors.text = 'Escreva a nota.'
  return errors
}

// ---------------------------------------------------------------------------
// Clinical attachments (bucket "clinical", folder of the patient)
// ---------------------------------------------------------------------------

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'
export const MAX_BYTES = 10 * 1024 * 1024
const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

export function extension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

export function fileType(file: Pick<File, 'name' | 'type'>): string | null {
  return TYPES[extension(file.name)] ?? (Object.values(TYPES).includes(file.type) ? file.type : null)
}

export function checkFile(file: Pick<File, 'name' | 'type' | 'size'> | null): string | null {
  if (!file) return 'Escolha um ficheiro.'
  if (!fileType(file)) return 'Só PDF ou imagens (PNG, JPG).'
  if (file.size === 0) return 'O ficheiro está vazio.'
  if (file.size > MAX_BYTES) return 'O ficheiro tem mais de 10 MB.'
  return null
}

/** "Análises agosto 2026.pdf" → "Análises agosto 2026". */
export function nameFromFile(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return (dot > 0 ? fileName.slice(0, dot) : fileName).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * The storage rules allow a file only under the patient's folder. The name in the path is the attachment id, so no
 * health detail from the file name ends up in the path.
 */
export function attachmentPath(patientId: string, attachmentId: string, fileName: string): string {
  return `${patientId}/${attachmentId}.${extension(fileName) || 'pdf'}`
}

export function downloadName(a: Pick<ClinicalAttachment, 'name' | 'storage_path'>): string {
  const ext = extension(a.storage_path)
  const clean = a.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'anexo'
  return ext ? `${clean}.${ext}` : clean
}
