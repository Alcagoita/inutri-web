// The reports page (INU-14): everything patients fill in the app, in one list. Pure rules, so they can be tested
// without a server. Made-up data only in tests. Tone (CLAUDE.md): curiosity, not judgement; three states, never red;
// behaviours before weight; a patient is compared only with herself.
import { lisbonToday, shortDate } from '../patients/model'
import { feedbackWeek } from '../patients/summary'
import { KIND_LABEL as REQUEST_LABEL, type DataRequest } from '../privacy/requests'

export type State = 'correu_bem' | 'a_construir' | 'ficou_para_a_proxima'

export const STATE_LABEL: Record<State, string> = {
  correu_bem: 'Correu bem',
  a_construir: 'A construir',
  ficou_para_a_proxima: 'Ficou para a próxima',
}

export interface ReportPatient {
  id: string
  name: string
  first_consult_date: string
}

export interface FeedbackRow {
  id: string
  patient_id: string
  week_start: string
  week_end: string
  on_glp1: boolean
  answers: Record<string, unknown>
  submitted_at: string
  read_at: string | null
  reply: string | null
  replied_at: string | null
}

export interface PatientMeasurement {
  id: string
  patient_id: string
  measured_on: string
  kind: 'weight' | 'waist' | 'hip' | 'fat_mass' | 'muscle_mass'
  value: number
  unit: 'kg' | 'cm' | 'percent'
  recorded_by: 'professional' | 'patient'
  status: 'confirmed' | 'pending'
  created_at: string
}

export interface PendingScan {
  id: string
  patient_id: string
  barcode: string
  scanned_at: string
}

/** State per answer key and value, as the database function feedback_state gives it. */
export type StateMap = Map<string, State | null>
export const stateKey = (question: string, value: string) => `${question}=${value}`

// ---------------------------------------------------------------------------
// The questions (docs/decisoes.md, "Perguntas do feedback semanal"; answer keys in docs/modelo-de-dados.md)
// ---------------------------------------------------------------------------

type Question = { key: string; label: string; kind: 'days' | 'option' | 'symptoms' | 'text' | 'measure' }

/** Behaviours first, then the free texts, weight and perimeter last. */
export const QUESTIONS: Question[] = [
  { key: 'adesao_dias', label: 'Seguir o plano', kind: 'days' },
  { key: 'proteina_dias', label: 'Proteína de acordo com o plano', kind: 'days' },
  { key: 'agua_dias', label: 'Água ao longo do dia', kind: 'days' },
  { key: 'atividade_dias', label: 'Atividade física (30 min)', kind: 'days' },
  { key: 'fora_plano_dias', label: 'Comer entre refeições, fora do plano', kind: 'days' },
  { key: 'stress', label: 'Comer por stress ou cansaço', kind: 'option' },
  { key: 'energia', label: 'Energia', kind: 'option' },
  { key: 'sono', label: 'Sono', kind: 'option' },
  { key: 'fome', label: 'Fome/apetite', kind: 'option' },
  { key: 'sintomas', label: 'Sintomas frequentes', kind: 'symptoms' },
  { key: 'o_que_correu_bem', label: 'O que correu bem', kind: 'text' },
  { key: 'dificuldade', label: 'Principal dificuldade', kind: 'text' },
  { key: 'melhorar', label: 'O que quer melhorar', kind: 'text' },
  { key: 'peso', label: 'Peso', kind: 'measure' },
  { key: 'perimetro', label: 'Perímetro da cintura', kind: 'measure' },
]

const OPTION_LABEL: Record<string, string> = {
  baixo: 'Baixo',
  equilibrado: 'Equilibrado',
  alto: 'Alto',
  baixa: 'Baixa',
  media: 'Média',
  boa: 'Boa',
  mal: 'Mal',
  razoavel: 'Razoável',
  bem: 'Bem',
  nunca: 'Nunca',
  as_vezes: 'Às vezes',
  varias_vezes: 'Várias vezes',
}

const SYMPTOM_LABEL: Record<string, string> = {
  nauseas: 'Náuseas',
  vomitos: 'Vómitos',
  enfartamento: 'Enfartamento',
  obstipacao: 'Obstipação',
  diarreia: 'Diarreia',
  refluxo: 'Refluxo',
  nenhum: 'Nenhum destes',
}

/** Answer keys whose state comes from feedback_state (days and three-option answers). */
export function stateQuestions(answers: Record<string, unknown>): { question: string; value: string }[] {
  return QUESTIONS.filter((q) => (q.kind === 'days' || q.kind === 'option') && answers[q.key] !== undefined && answers[q.key] !== null).map(
    (q) => ({ question: q.key, value: String(answers[q.key]) }),
  )
}

const ONE = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const UP_TO_ONE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })

export interface AnswerLine {
  key: string
  label: string
  value: string
  state: State | null
}

/** The answers of a feedback, in the order of QUESTIONS, with their state. The open question is apart. */
export function answerLines(answers: Record<string, unknown>, states: StateMap): AnswerLine[] {
  const out: AnswerLine[] = []
  for (const q of QUESTIONS) {
    const raw = answers[q.key]
    if (raw === undefined || raw === null || raw === '') continue
    let value: string
    if (q.kind === 'days') value = Number(raw) === 1 ? '1 dia' : `${Number(raw)} dias`
    else if (q.kind === 'option') value = OPTION_LABEL[String(raw)] ?? String(raw)
    else if (q.kind === 'symptoms') value = (Array.isArray(raw) ? raw : [raw]).map((s) => SYMPTOM_LABEL[String(s)] ?? String(s)).join(', ')
    else if (q.kind === 'measure') value = q.key === 'peso' ? `${ONE.format(Number(raw))} kg` : `${UP_TO_ONE.format(Number(raw))} cm`
    else value = String(raw)
    const state = q.kind === 'days' || q.kind === 'option' ? (states.get(stateKey(q.key, String(raw))) ?? null) : null
    out.push({ key: q.key, label: q.label, value, state })
  }
  return out
}

/** The open question to the professional, if any. */
export function openQuestion(answers: Record<string, unknown>): string | null {
  const m = answers.mensagem
  return typeof m === 'string' && m.trim() ? m.trim() : null
}

/** "5 correram bem, 2 a construir, 1 para a próxima": counts only, no score. */
export function stateSummary(lines: AnswerLine[]): string {
  const count = (s: State) => lines.filter((l) => l.state === s).length
  const parts: string[] = []
  const good = count('correu_bem')
  const building = count('a_construir')
  const next = count('ficou_para_a_proxima')
  if (good) parts.push(`${good} ${good === 1 ? 'correu bem' : 'correram bem'}`)
  if (building) parts.push(`${building} a construir`)
  if (next) parts.push(`${next} para a próxima`)
  return parts.join(', ') || 'sem respostas com estado'
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export type ReportType = 'feedback' | 'measurement' | 'product' | 'question' | 'data_request'

export const TYPE_LABEL: Record<ReportType, string> = {
  feedback: 'Feedback semanal',
  measurement: 'Medição',
  product: 'Produto por ligar',
  question: 'Pergunta',
  data_request: 'Pedido de dados',
}

export const FILTERS: { type: ReportType | 'all'; label: string }[] = [
  { type: 'all', label: 'Todos' },
  { type: 'feedback', label: 'Feedback semanal' },
  { type: 'measurement', label: 'Medições' },
  { type: 'product', label: 'Produtos por ligar' },
  { type: 'question', label: 'Perguntas' },
  { type: 'data_request', label: 'Pedidos de dados' },
]

export interface ReportItem {
  key: string
  type: ReportType
  patient: ReportPatient
  summary: string
  at: string
  isNew: boolean
  /** feedback id, the measurement group key, the scan id, or the data request id */
  ref: string
}

const KIND_LABEL: Record<PatientMeasurement['kind'], string> = {
  weight: 'Peso',
  waist: 'Perímetro da cintura',
  hip: 'Perímetro da anca',
  fat_mass: 'Massa gorda',
  muscle_mass: 'Massa muscular',
}

export const kindLabel = (k: PatientMeasurement['kind']) => KIND_LABEL[k]

export function formatValue(value: number, unit: PatientMeasurement['unit']): string {
  if (unit === 'cm') return `${UP_TO_ONE.format(value)} cm`
  return `${ONE.format(value)} ${unit === 'kg' ? 'kg' : '%'}`
}

/** A patient's measurements sent from the app on one day, shown together. */
export interface MeasurementGroup {
  key: string
  patient_id: string
  measured_on: string
  items: PatientMeasurement[]
}

export function measurementGroups(list: PatientMeasurement[]): MeasurementGroup[] {
  const groups = new Map<string, MeasurementGroup>()
  for (const m of list) {
    if (m.recorded_by !== 'patient') continue
    const key = `${m.patient_id}|${m.measured_on}`
    const g = groups.get(key) ?? { key, patient_id: m.patient_id, measured_on: m.measured_on, items: [] }
    g.items.push(m)
    groups.set(key, g)
  }
  return [...groups.values()]
}

export function reportItems(
  patients: ReportPatient[],
  feedback: FeedbackRow[],
  measurements: PatientMeasurement[],
  scans: PendingScan[],
  states: StateMap,
  requests: DataRequest[] = [],
): ReportItem[] {
  const byId = new Map(patients.map((p) => [p.id, p]))
  const items: ReportItem[] = []
  for (const f of feedback) {
    const patient = byId.get(f.patient_id)
    if (!patient) continue
    const week = feedbackWeek(f.week_start, patient.first_consult_date)
    const summary = stateSummary(answerLines(f.answers, states))
    items.push({
      key: `f-${f.id}`,
      type: 'feedback',
      patient,
      summary: `Semana ${week} · ${summary}${f.reply ? ' · respondido' : ''}`,
      at: f.submitted_at,
      isNew: f.read_at === null,
      ref: f.id,
    })
    const question = openQuestion(f.answers)
    if (question)
      items.push({
        key: `q-${f.id}`,
        type: 'question',
        patient,
        summary: `«${question}»${f.reply ? ' · respondido' : ''}`,
        at: f.submitted_at,
        isNew: f.read_at === null,
        ref: f.id,
      })
  }
  for (const g of measurementGroups(measurements)) {
    const patient = byId.get(g.patient_id)
    if (!patient) continue
    const pending = g.items.some((m) => m.status === 'pending')
    const values = g.items.map((m, i) => `${i === 0 ? KIND_LABEL[m.kind] : KIND_LABEL[m.kind].toLowerCase()} ${formatValue(m.value, m.unit)}`)
    items.push({
      key: `m-${g.key}`,
      type: 'measurement',
      patient,
      summary: `${values.join(' · ')} · ${pending ? 'por confirmar' : 'confirmada'}`,
      at: g.items.map((m) => m.created_at).sort().at(-1)!,
      isNew: pending,
      ref: g.key,
    })
  }
  for (const s of scans) {
    const patient = byId.get(s.patient_id)
    if (!patient) continue
    items.push({
      key: `p-${s.id}`,
      type: 'product',
      patient,
      summary: `Código ${s.barcode} lido no guia de compras · ligar a um alimento`,
      at: s.scanned_at,
      isNew: true,
      ref: s.id,
    })
  }
  // Requests from the app (INU-22): new until the professional marks them as handled.
  for (const r of requests) {
    const patient = byId.get(r.patient_id)
    if (!patient) continue
    items.push({
      key: `r-${r.id}`,
      type: 'data_request',
      patient,
      summary: `${REQUEST_LABEL[r.kind]} · ${r.handled_at ? 'tratado' : 'por tratar'}`,
      at: r.created_at,
      isNew: r.handled_at === null,
      ref: r.id,
    })
  }
  return items.sort((a, b) => b.at.localeCompare(a.at))
}

export function filterItems(items: ReportItem[], type: ReportType | 'all', patientId: string): ReportItem[] {
  return items.filter((i) => (type === 'all' || i.type === type) && (patientId === '' || i.patient.id === patientId))
}

/** How many reports are new: the number in the menu. */
export function newCount(items: ReportItem[]): number {
  return items.filter((i) => i.isNew).length
}

/** "Hoje, 09:12", "Ontem, 20:30", "Sábado" (this week), or "16 nov". Times in Lisbon. */
export function whenLabel(at: string, now: Date): string {
  const day = lisbonToday(new Date(at))
  const today = lisbonToday(now)
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)
  const time = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  if (diff <= 0) return `Hoje, ${time}`
  if (diff === 1) return `Ontem, ${time}`
  if (diff < 7) {
    const weekday = new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', weekday: 'long' }).format(new Date(at))
    return weekday.charAt(0).toUpperCase() + weekday.slice(1)
  }
  return shortDate(day, day.slice(0, 4) !== today.slice(0, 4))
}

/** "16–22 nov" or "29 nov – 5 dez". */
export function weekRange(start: string, end: string): string {
  const [, sm] = start.split('-')
  const [, em] = end.split('-')
  return sm === em ? `${Number(start.slice(8))}–${shortDate(end)}` : `${shortDate(start)} – ${shortDate(end)}`
}

// ---------------------------------------------------------------------------
// Measurements: compare with her last record, confirm or correct
// ---------------------------------------------------------------------------

/** Her last confirmed value of the same kind before this one, for the comparison. */
export function lastRecord(m: PatientMeasurement, all: PatientMeasurement[]): PatientMeasurement | null {
  return (
    all
      .filter((x) => x.patient_id === m.patient_id && x.kind === m.kind && x.status === 'confirmed' && x.id !== m.id && x.measured_on <= m.measured_on)
      .sort((a, b) => b.measured_on.localeCompare(a.measured_on))[0] ?? null
  )
}

/** "86,1 kg · consulta 16 nov" or "86,1 kg · app 9 nov". */
export function lastRecordLabel(last: PatientMeasurement | null): string {
  if (!last) return 'Primeiro registo'
  return `${formatValue(last.value, last.unit)} · ${last.recorded_by === 'professional' ? 'consulta' : 'app'} ${shortDate(last.measured_on)}`
}

/** A corrected value: a positive number with one decimal (comma or dot), % up to 100. */
export function readCorrection(text: string, unit: PatientMeasurement['unit']): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d+(\.\d)?$/.test(t)) return null
  const n = Number(t)
  if (n <= 0 || n >= 10000 || (unit === 'percent' && n > 100)) return null
  return n
}

// ---------------------------------------------------------------------------
// The reply: one short reply per feedback, not a chat
// ---------------------------------------------------------------------------

export const REPLY_MAX = 500

export function checkReply(text: string): string | null {
  if (!text.trim()) return 'Escreva a resposta.'
  if (text.trim().length > REPLY_MAX) return `A resposta é curta: até ${REPLY_MAX} caracteres.`
  return null
}
