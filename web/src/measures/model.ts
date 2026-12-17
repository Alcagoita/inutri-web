// Measurements and GLP-1 doses (INU-13): pure rules, so they can be tested without a server. Made-up data only in tests.
// The website only records what the professional measured and the doses she indicates: it never advises.
// Everything works the same for every app status, "Sem app" included (INU-48).
import { shortDate } from '../patients/model'

export type Kind = 'weight' | 'waist' | 'hip' | 'fat_mass' | 'muscle_mass'
export type Unit = 'kg' | 'cm' | 'percent'
export type MassDisplay = 'kg' | 'percent'
export type MassKind = 'fat_mass' | 'muscle_mass'

export interface Measurement {
  id: string
  measured_on: string
  kind: Kind
  value: number
  unit: Unit
  recorded_by: 'professional' | 'patient'
  status: 'confirmed' | 'pending'
}

export interface DoseRecord {
  id: string
  taken_on: string
  medication: string
  dose_mg: number
}

/** The patient's choice of kg or % for fat and muscle mass (patients.fat_mass_display, muscle_mass_display). */
export type Display = Record<MassKind, MassDisplay>

export const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'weight', label: 'Peso' },
  { kind: 'waist', label: 'Perímetro da cintura' },
  { kind: 'hip', label: 'Perímetro da anca' },
  { kind: 'fat_mass', label: 'Massa gorda' },
  { kind: 'muscle_mass', label: 'Massa muscular' },
]

export const isMass = (kind: Kind): kind is MassKind => kind === 'fat_mass' || kind === 'muscle_mass'

// ---------------------------------------------------------------------------
// Showing values
// ---------------------------------------------------------------------------

const ONE = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const UP_TO_ONE = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 })
const UP_TO_TWO = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 2 })

/** "86,0 kg", "94 cm", "31,2 %". */
export function formatMeasure(value: number, unit: Unit): string {
  if (unit === 'cm') return `${UP_TO_ONE.format(value)} cm`
  return `${ONE.format(value)} ${unit === 'kg' ? 'kg' : '%'}`
}

export function formatDose(dose: Pick<DoseRecord, 'dose_mg'>): string {
  return `${UP_TO_TWO.format(dose.dose_mg)} mg`
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** The confirmed weight measured on a day, if any. */
function weightOn(date: string, all: Measurement[]): number | null {
  const w = all.find((m) => m.kind === 'weight' && m.measured_on === date && m.status === 'confirmed')
  return w ? w.value : null
}

/**
 * A value in the unit the patient's page shows. Fat and muscle mass convert between kg and % with the confirmed
 * weight of the same day; without one, the value stays in its recorded unit.
 */
export function shown(m: Measurement, all: Measurement[], display: Display): { value: number; unit: Unit } {
  if (!isMass(m.kind) || m.unit === display[m.kind]) return { value: m.value, unit: m.unit }
  const weight = weightOn(m.measured_on, all)
  if (weight === null) return { value: m.value, unit: m.unit }
  return display[m.kind] === 'percent'
    ? { value: round1((m.value / weight) * 100), unit: 'percent' }
    : { value: round1((m.value * weight) / 100), unit: 'kg' }
}

// ---------------------------------------------------------------------------
// The records table: one row per day and per person who recorded
// ---------------------------------------------------------------------------

export interface RecordRow {
  key: string
  date: string
  recorded_by: 'professional' | 'patient'
  /** A patient's entry waits for the professional's confirmation (done in the reports, not here). */
  pending: boolean
  values: Partial<Record<Kind, Measurement>>
  /** Doses are recorded only by the professional. */
  doses: DoseRecord[]
}

/** Newest first; on the same day, the professional's row before the patient's. */
export function recordRows(measurements: Measurement[], doses: DoseRecord[]): RecordRow[] {
  const rows = new Map<string, RecordRow>()
  const row = (date: string, by: RecordRow['recorded_by'], pending: boolean) => {
    const key = `${date}|${by}|${pending ? 'p' : 'c'}`
    let r = rows.get(key)
    if (!r) rows.set(key, (r = { key, date, recorded_by: by, pending, values: {}, doses: [] }))
    return r
  }
  for (const m of measurements) row(m.measured_on, m.recorded_by, m.status === 'pending').values[m.kind] = m
  for (const d of doses) row(d.taken_on, 'professional', false).doses.push(d)
  const order = (r: RecordRow) => (r.recorded_by === 'professional' ? 0 : r.pending ? 2 : 1)
  return [...rows.values()].sort((a, b) => b.date.localeCompare(a.date) || order(a) - order(b))
}

/** "Nutricionista", "Ana, na app" or "Ana, na app · por confirmar". */
export function recordedByLabel(row: Pick<RecordRow, 'recorded_by' | 'pending'>, patientName: string): string {
  if (row.recorded_by === 'professional') return 'Nutricionista'
  const first = patientName.trim().split(/\s+/)[0]
  return `${first}, na app${row.pending ? ' · por confirmar' : ''}`
}

// ---------------------------------------------------------------------------
// The chart
// ---------------------------------------------------------------------------

export interface ChartPoint {
  date: string
  value: number
}

/**
 * Points of one measure, oldest first, in the unit shown: confirmed values only (a patient's entry reaches the
 * chart once confirmed). Values that cannot be shown in that unit (no weight on the day) are left out and counted.
 */
export function chartSeries(
  kind: Kind,
  measurements: Measurement[],
  display: Display,
): { unit: Unit; points: ChartPoint[]; left_out: number } {
  const unit: Unit = kind === 'weight' ? 'kg' : isMass(kind) ? display[kind] : 'cm'
  const points: ChartPoint[] = []
  let left_out = 0
  for (const m of measurements) {
    if (m.kind !== kind || m.status !== 'confirmed') continue
    const s = shown(m, measurements, display)
    if (s.unit === unit) points.push({ date: m.measured_on, value: s.value })
    else left_out++
  }
  points.sort((a, b) => a.date.localeCompare(b.date))
  return { unit, points, left_out }
}

export interface ChartGeometry {
  /** Horizontal lines with their labels, top to bottom. */
  ticks: { y: number; label: string }[]
  points: { x: number; y: number; date: string; value: number }[]
  doses: { x: number; date: string; label: string }[]
  /** Dates under the axis. */
  dates: { x: number; label: string }[]
}

export const CHART = { width: 800, height: 250, left: 52, right: 780, top: 30, bottom: 190 }

function niceStep(range: number): number {
  const raw = range / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * power >= raw) return m * power
  return 10 * power
}

/** Positions in the 800 × 250 chart: time on x (from the first point or dose to the last), the measure on y. */
export function chartGeometry(points: ChartPoint[], doses: DoseRecord[], unit: Unit): ChartGeometry {
  const days = [...points.map((p) => p.date), ...doses.map((d) => d.taken_on)].sort()
  if (days.length === 0) return { ticks: [], points: [], doses: [], dates: [] }
  const t = (date: string) => Date.parse(`${date}T00:00:00Z`)
  const first = t(days[0])
  const span = t(days[days.length - 1]) - first
  const x = (date: string) =>
    span === 0 ? (CHART.left + CHART.right) / 2 : CHART.left + ((t(date) - first) / span) * (CHART.right - CHART.left)

  const values = points.map((p) => p.value)
  let lo = Math.min(...values, Infinity)
  let hi = Math.max(...values, -Infinity)
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1]
  if (hi - lo < 1) [lo, hi] = [lo - 1, hi + 1]
  const step = niceStep(hi - lo)
  const min = Math.floor(lo / step) * step
  const max = Math.ceil(hi / step) * step
  const y = (v: number) => CHART.bottom - ((v - min) / (max - min)) * (CHART.bottom - CHART.top)
  const suffix = unit === 'percent' ? ' %' : ` ${unit}`

  const ticks: ChartGeometry['ticks'] = []
  for (let v = max, i = 0; v >= min - step / 2; v -= step, i++)
    ticks.push({ y: y(v), label: `${UP_TO_ONE.format(round1(v))}${i === 0 ? suffix : ''}` })

  // At most 5 dates under the axis, evenly picked from the points and doses.
  const unique = [...new Set(days)]
  const pick = unique.length <= 5 ? unique : [0, 1, 2, 3, 4].map((i) => unique[Math.round((i * (unique.length - 1)) / 4)])
  const withYear = days[0].slice(0, 4) !== days[days.length - 1].slice(0, 4)

  return {
    ticks,
    points: points.map((p) => ({ x: x(p.date), y: y(p.value), date: p.date, value: p.value })),
    doses: doses
      .slice()
      .sort((a, b) => a.taken_on.localeCompare(b.taken_on))
      .map((d) => ({ x: x(d.taken_on), date: d.taken_on, label: formatDose(d) })),
    dates: pick.map((d) => ({ x: x(d), label: shortDate(d, withYear) })),
  }
}

/** What a screen reader hears for the chart. */
export function chartDescription(label: string, series: ReturnType<typeof chartSeries>, doses: DoseRecord[]): string {
  const { points, unit } = series
  const parts: string[] = []
  if (points.length === 0) parts.push(`${label}: ainda sem registos confirmados`)
  else if (points.length === 1)
    parts.push(`${label}: ${formatMeasure(points[0].value, unit)} a ${shortDate(points[0].date, true)}`)
  else {
    const a = points[0]
    const b = points[points.length - 1]
    parts.push(
      `${label}: de ${formatMeasure(a.value, unit)} a ${shortDate(a.date, true)} para ${formatMeasure(b.value, unit)} a ${shortDate(b.date, true)}`,
    )
  }
  if (doses.length) parts.push(`doses registadas a ${doses.map((d) => shortDate(d.taken_on)).join(', ')}`)
  return parts.join('; ')
}

// ---------------------------------------------------------------------------
// Recording and correcting
// ---------------------------------------------------------------------------

export interface MeasureForm {
  date: string
  weight: string
  waist: string
  hip: string
  fat_mass: string
  fat_mass_unit: MassDisplay
  muscle_mass: string
  muscle_mass_unit: MassDisplay
  medication: string
  dose_mg: string
}

export type MeasureFormErrors = Partial<Record<keyof MeasureForm | 'form', string>>

export function emptyMeasureForm(today: string, display: Display): MeasureForm {
  return {
    date: today,
    weight: '',
    waist: '',
    hip: '',
    fat_mass: '',
    fat_mass_unit: display.fat_mass,
    muscle_mass: '',
    muscle_mass_unit: display.muscle_mass,
    medication: '',
    dose_mg: '',
  }
}

const typed = (n: number) => String(n).replace('.', ',')

/** The form filled with a row of the professional, to correct it. */
export function formFromRow(row: RecordRow, display: Display): MeasureForm {
  const v = row.values
  const dose = row.doses[0]
  return {
    date: row.date,
    weight: v.weight ? typed(v.weight.value) : '',
    waist: v.waist ? typed(v.waist.value) : '',
    hip: v.hip ? typed(v.hip.value) : '',
    fat_mass: v.fat_mass ? typed(v.fat_mass.value) : '',
    fat_mass_unit: v.fat_mass ? (v.fat_mass.unit as MassDisplay) : display.fat_mass,
    muscle_mass: v.muscle_mass ? typed(v.muscle_mass.value) : '',
    muscle_mass_unit: v.muscle_mass ? (v.muscle_mass.unit as MassDisplay) : display.muscle_mass,
    medication: dose?.medication ?? '',
    dose_mg: dose ? typed(dose.dose_mg) : '',
  }
}

export interface Entry {
  kind: Kind
  value: number
  unit: Unit
}

export interface CheckedForm {
  date: string
  entries: Entry[]
  dose: { medication: string; dose_mg: number } | null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** A positive number with up to `decimals` decimals (comma or dot) below `limit`; else null. */
function readNumber(text: string, decimals: number, limit: number): number | null {
  const t = text.trim().replace(',', '.')
  if (!t || !new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`).test(t)) return null
  const n = Number(t)
  return n > 0 && n < limit ? n : null
}

/**
 * Checks the form: a date not after today, at least one value, each a positive number with one decimal
 * (fat and muscle mass in % up to 100), and a dose as medication plus mg, both or neither.
 */
export function validateMeasureForm(form: MeasureForm, today: string): { checked: CheckedForm } | { errors: MeasureFormErrors } {
  const errors: MeasureFormErrors = {}
  if (!DATE.test(form.date)) errors.date = 'Escreva a data.'
  else if (form.date > today) errors.date = 'A data não pode ser depois de hoje.'

  const entries: Entry[] = []
  const fields: { kind: Kind; unit: Unit }[] = [
    { kind: 'weight', unit: 'kg' },
    { kind: 'waist', unit: 'cm' },
    { kind: 'hip', unit: 'cm' },
    { kind: 'fat_mass', unit: form.fat_mass_unit },
    { kind: 'muscle_mass', unit: form.muscle_mass_unit },
  ]
  for (const { kind, unit } of fields) {
    const text = form[kind]
    if (!text.trim()) continue
    const value = readNumber(text, 1, unit === 'percent' ? 100.01 : 10000)
    if (value === null)
      errors[kind] = unit === 'percent' ? 'Um número entre 0 e 100, com uma casa decimal.' : 'Um número maior que 0, com uma casa decimal.'
    else entries.push({ kind, value, unit })
  }

  let dose: CheckedForm['dose'] = null
  const medication = form.medication.trim()
  if (medication || form.dose_mg.trim()) {
    const mg = readNumber(form.dose_mg, 2, 1000)
    if (!medication) errors.medication = 'Escreva o medicamento.'
    if (mg === null) errors.dose_mg = 'A dose em mg, maior que 0, com até duas casas decimais.'
    if (medication && mg !== null) dose = { medication, dose_mg: mg }
  }

  if (!Object.keys(errors).length && entries.length === 0 && !dose) errors.form = 'Escreva pelo menos uma medição ou uma dose.'
  if (Object.keys(errors).length) return { errors }
  return { checked: { date: form.date, entries, dose } }
}

/** What saving the form changes in the database. */
export interface MeasureChanges {
  insert: (Entry & { measured_on: string })[]
  update: { id: string; measured_on: string; value: number; unit: Unit }[]
  remove: string[]
  doseInsert: { taken_on: string; medication: string; dose_mg: number } | null
  doseUpdate: { id: string; taken_on: string; medication: string; dose_mg: number } | null
  doseRemove: string | null
}

/** The professional's own row on a day, if any: a day has at most one. */
export function professionalRowOn(rows: RecordRow[], date: string): RecordRow | null {
  return rows.find((r) => r.recorded_by === 'professional' && r.date === date) ?? null
}

/**
 * Correcting a row of the professional (`merge` false) updates the values still there (date included), adds the
 * new ones and removes the cleared ones; the same for its dose. A new record (`merge` true) on a day that already
 * has her row adds to that row and changes only the values typed; on another day `row` is null and it inserts all.
 */
export function changesFor(row: RecordRow | null, checked: CheckedForm, merge = false): MeasureChanges {
  const out: MeasureChanges = { insert: [], update: [], remove: [], doseInsert: null, doseUpdate: null, doseRemove: null }
  const date = checked.date
  for (const e of checked.entries) {
    const old = row?.values[e.kind]
    if (old) out.update.push({ id: old.id, measured_on: date, value: e.value, unit: e.unit })
    else out.insert.push({ ...e, measured_on: date })
  }
  if (row && !merge)
    for (const m of Object.values(row.values)) if (m && !checked.entries.some((e) => e.kind === m.kind)) out.remove.push(m.id)
  const oldDose = row?.doses[0]
  if (checked.dose && oldDose) out.doseUpdate = { id: oldDose.id, taken_on: date, ...checked.dose }
  else if (checked.dose) out.doseInsert = { taken_on: date, ...checked.dose }
  else if (oldDose && !merge) out.doseRemove = oldDose.id
  return out
}
