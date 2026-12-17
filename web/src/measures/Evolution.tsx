import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { shortDate } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  CHART,
  KINDS,
  changesFor,
  chartDescription,
  chartGeometry,
  chartSeries,
  emptyMeasureForm,
  formFromRow,
  formatDose,
  formatMeasure,
  isMass,
  professionalRowOn,
  recordRows,
  recordedByLabel,
  shown,
  validateMeasureForm,
  type Display,
  type DoseRecord,
  type Kind,
  type MassDisplay,
  type MeasureChanges,
  type MeasureForm,
  type MeasureFormErrors,
  type Measurement,
  type RecordRow,
} from './model'
import type { MeasureRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

const MEDICATIONS = ['semaglutido', 'tirzepatido', 'liraglutido']

function Chart({ kind, data }: { kind: Kind; data: { measurements: Measurement[]; doses: DoseRecord[]; display: Display } }) {
  const label = KINDS.find((k) => k.kind === kind)!.label
  const series = chartSeries(kind, data.measurements, data.display)
  const g = chartGeometry(series.points, data.doses, series.unit)
  if (series.points.length === 0 && data.doses.length === 0)
    return <p className="muted">Ainda sem registos confirmados de {label.toLowerCase()}.</p>
  const doseBase = CHART.bottom + 24
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${CHART.width} ${CHART.height}`} role="img" aria-label={chartDescription(label, series, data.doses)}>
        <g className="chart-grid">
          {g.ticks.map((t) => (
            <line key={t.y} x1={CHART.left} x2={CHART.right} y1={t.y} y2={t.y} />
          ))}
        </g>
        <g className="chart-label">
          {g.ticks.map((t) => (
            <text key={t.y} x={4} y={t.y + 4}>
              {t.label}
            </text>
          ))}
          {g.dates.map((d) => (
            <text key={d.x} x={d.x} y={CHART.height - 4} textAnchor="middle">
              {d.label}
            </text>
          ))}
        </g>
        <g className="chart-dose-line">
          {g.doses.map((d) => (
            <line key={`l${d.date}${d.label}`} x1={d.x} x2={d.x} y1={doseBase - 10} y2={CHART.top} />
          ))}
        </g>
        {g.points.length > 1 && <polyline className="chart-line" points={g.points.map((p) => `${p.x},${p.y}`).join(' ')} />}
        <g className="chart-point">
          {g.points.map((p) => (
            <circle key={p.date} cx={p.x} cy={p.y} r={4}>
              <title>
                {shortDate(p.date, true)}: {formatMeasure(p.value, series.unit)}
              </title>
            </circle>
          ))}
        </g>
        <g className="chart-dose">
          {g.doses.map((d) => (
            <g key={`d${d.date}${d.label}`}>
              <rect x={d.x - 6} y={doseBase - 6} width={12} height={12} rx={2} transform={`rotate(45 ${d.x} ${doseBase})`} />
              <text x={d.x + 12} y={doseBase + 4}>
                {d.label}
              </text>
            </g>
          ))}
        </g>
      </svg>
      <div className="chart-legend small">
        <span>
          <svg width="18" height="4" aria-hidden="true">
            <rect width="18" height="4" rx="2" className="legend-line" />
          </svg>
          {label} (registos confirmados)
        </span>
        {data.doses.length > 0 && (
          <span>
            <svg width="12" height="12" aria-hidden="true">
              <rect x="2" y="2" width="8" height="8" className="legend-dose" transform="rotate(45 6 6)" />
            </svg>
            Dose registada pela nutricionista (também visível na app)
          </span>
        )}
      </div>
      {series.left_out > 0 && (
        <p className="muted small">
          {series.left_out === 1 ? '1 registo não aparece' : `${series.left_out} registos não aparecem`} no gráfico: está noutra
          unidade e não há peso no mesmo dia para converter.
        </p>
      )}
    </>
  )
}

/**
 * The evolution and records of a patient (INU-13): a chart per measure with the doses marked, the kg or % choice
 * for body composition, and the records table, where the professional records and corrects. Works for every app
 * status, "Sem app" included.
 */
export function Evolution({
  patient,
  repository,
  today,
  onSaved,
}: {
  patient: { id: string; name: string; on_glp1: boolean }
  repository: MeasureRepository
  today: string
  /** Called after a save, so the summary cards follow. */
  onSaved?: () => void
}) {
  const [data, setData] = useState<{ measurements: Measurement[]; doses: DoseRecord[]; display: Display } | null>(null)
  const [kind, setKind] = useState<Kind>('weight')
  const [editing, setEditing] = useState<RecordRow | 'new' | null>(null)
  const [form, setForm] = useState<MeasureForm | null>(null)
  const [errors, setErrors] = useState<MeasureFormErrors>({})
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await repository.load(patient.id))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, patient.id])

  useEffect(() => {
    void load()
  }, [load])

  const rows = useMemo(() => (data ? recordRows(data.measurements, data.doses) : []), [data])
  const showDoses = patient.on_glp1 || (data?.doses.length ?? 0) > 0

  function openForm(row: RecordRow | 'new') {
    if (!data) return
    setEditing(row)
    setForm(row === 'new' ? emptyMeasureForm(today, data.display) : formFromRow(row, data.display))
    setErrors({})
    setConfirmRemove(false)
    setNotice(null)
  }

  function closeForm() {
    setEditing(null)
    setForm(null)
    setErrors({})
    setConfirmRemove(false)
  }

  async function apply(changes: MeasureChanges, done: string) {
    setBusy(true)
    setNotice(null)
    try {
      await repository.save(patient.id, changes)
      closeForm()
      await load()
      onSaved?.()
      setNotice({ text: done })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!form || !editing) return
    const result = validateMeasureForm(form, today)
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    const { checked } = result
    const sameDay = professionalRowOn(rows, checked.date)
    if (editing !== 'new' && sameDay && sameDay.key !== editing.key) {
      setErrors({ date: `Já tem um registo a ${shortDate(checked.date, true)}. Corrija esse registo.` })
      return
    }
    setErrors({})
    const changes = editing === 'new' ? changesFor(sameDay, checked, true) : changesFor(editing, checked)
    await apply(changes, editing === 'new' ? 'Registo guardado.' : 'Registo corrigido.')
  }

  async function onRemove() {
    if (!editing || editing === 'new') return
    await apply(
      {
        insert: [],
        update: [],
        remove: Object.values(editing.values).map((m) => m!.id),
        doseInsert: null,
        doseUpdate: null,
        doseRemove: editing.doses[0]?.id ?? null,
      },
      'Registo apagado.',
    )
  }

  async function changeDisplay(unit: MassDisplay) {
    if (!data || !isMass(kind) || data.display[kind] === unit) return
    const before = data
    setData({ ...data, display: { ...data.display, [kind]: unit } })
    try {
      await repository.setDisplay(patient.id, kind, unit)
    } catch (e) {
      setData(before)
      setNotice({ text: message(e), error: true })
    }
  }

  if (!data)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const field = (name: keyof MeasureForm) => ({
    value: form![name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form!, [name]: e.target.value }),
    'aria-invalid': errors[name] ? true : undefined,
  })
  const fieldError = (name: keyof MeasureForm) => errors[name] && <span className="field-error">{errors[name]}</span>
  const label = KINDS.find((k) => k.kind === kind)!.label
  const cell = (row: RecordRow, k: Kind) => {
    const m = row.values[k]
    if (!m) return '—'
    const s = shown(m, data.measurements, data.display)
    return formatMeasure(s.value, s.unit)
  }

  return (
    <>
      <section className="card evolution" aria-labelledby="evolution-title">
        <div className="section-head">
          <h2 id="evolution-title">
            Evolução · {label}
            {data.doses.length > 0 ? ' e doses de GLP-1' : ''}
          </h2>
          <div className="chips" role="group" aria-label="Medida no gráfico">
            {KINDS.map((k) => (
              <button key={k.kind} type="button" className="chip" aria-pressed={k.kind === kind} onClick={() => setKind(k.kind)}>
                {k.label}
              </button>
            ))}
          </div>
        </div>
        {isMass(kind) && (
          <div className="unit-switch small" role="group" aria-label={`Unidade da ${label.toLowerCase()}`}>
            {label} em
            {(['kg', 'percent'] as const).map((u) => (
              <button
                key={u}
                type="button"
                className="chip"
                aria-pressed={data.display[kind] === u}
                onClick={() => void changeDisplay(u)}
              >
                {u === 'kg' ? 'kg' : '%'}
              </button>
            ))}
            <span className="muted">· guardado para esta paciente; converte com o peso do mesmo dia</span>
          </div>
        )}
        <Chart kind={kind} data={data} />
      </section>

      <section className="card" aria-labelledby="records-title">
        <div className="section-head">
          <div>
            <h2 id="records-title">Registos</h2>
            <p className="muted small">Feitos pela nutricionista no website ou por {patient.name.split(' ')[0]} na app.</p>
          </div>
          {!form && (
            <button type="button" className="button" onClick={() => openForm('new')}>
              + Registar medição
            </button>
          )}
        </div>

        {notice && (
          <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
            {notice.text}
          </p>
        )}

        {form && editing && (
          <form className="measure-form" onSubmit={onSubmit} noValidate aria-label={editing === 'new' ? 'Registar medição' : 'Corrigir registo'}>
            <h3>{editing === 'new' ? 'Registar medição' : `Corrigir o registo de ${shortDate(editing.date, true)}`}</h3>
            <div className="measure-fields">
              <div className="field">
                <label htmlFor="m-date">Data</label>
                <input id="m-date" type="date" max={today} {...field('date')} />
                {fieldError('date')}
              </div>
              <div className="field">
                <label htmlFor="m-weight">Peso (kg)</label>
                <input id="m-weight" inputMode="decimal" {...field('weight')} />
                {fieldError('weight')}
              </div>
              <div className="field">
                <label htmlFor="m-waist">Perímetro da cintura (cm)</label>
                <input id="m-waist" inputMode="decimal" {...field('waist')} />
                {fieldError('waist')}
              </div>
              <div className="field">
                <label htmlFor="m-hip">Perímetro da anca (cm)</label>
                <input id="m-hip" inputMode="decimal" {...field('hip')} />
                {fieldError('hip')}
              </div>
              {(['fat_mass', 'muscle_mass'] as const).map((k) => (
                <div className="field" key={k}>
                  <label htmlFor={`m-${k}`}>{k === 'fat_mass' ? 'Massa gorda' : 'Massa muscular'}</label>
                  <div className="with-unit">
                    <input id={`m-${k}`} inputMode="decimal" {...field(k)} />
                    <select aria-label={`Unidade da ${k === 'fat_mass' ? 'massa gorda' : 'massa muscular'}`} {...field(`${k}_unit`)}>
                      <option value="kg">kg</option>
                      <option value="percent">%</option>
                    </select>
                  </div>
                  {fieldError(k)}
                </div>
              ))}
              {showDoses && (
                <>
                  <div className="field">
                    <label htmlFor="m-medication">Medicamento GLP-1</label>
                    <input id="m-medication" list="m-medications" {...field('medication')} />
                    <datalist id="m-medications">
                      {MEDICATIONS.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                    {fieldError('medication')}
                  </div>
                  <div className="field">
                    <label htmlFor="m-dose">Dose (mg)</label>
                    <input id="m-dose" inputMode="decimal" {...field('dose_mg')} />
                    {fieldError('dose_mg')}
                  </div>
                </>
              )}
            </div>
            {showDoses && <p className="muted small">Registe a dose que a paciente faz. A app só a mostra e nunca dá conselhos sobre doses.</p>}
            {errors.form && <p className="field-error">{errors.form}</p>}
            <div className="form-actions">
              <button type="submit" className="button" disabled={busy}>
                Guardar
              </button>
              <button type="button" className="button secondary" onClick={closeForm} disabled={busy}>
                Cancelar
              </button>
              {editing !== 'new' &&
                (confirmRemove ? (
                  <>
                    <button type="button" className="button secondary" onClick={() => void onRemove()} disabled={busy}>
                      Apagar mesmo este registo
                    </button>
                    <span className="small">Apaga as medições{editing.doses.length ? ' e a dose' : ''} deste dia.</span>
                  </>
                ) : (
                  <button type="button" className="link" onClick={() => setConfirmRemove(true)} disabled={busy}>
                    Apagar registo
                  </button>
                ))}
            </div>
          </form>
        )}

        {rows.length === 0 ? (
          <p className="muted">Ainda sem registos.</p>
        ) : (
          <div className="table-scroll">
            <table className="records-table">
              <thead>
                <tr>
                  <th>Data</th>
                  {KINDS.map((k) => (
                    <th key={k.kind}>{k.label}</th>
                  ))}
                  {showDoses && <th>Dose GLP-1</th>}
                  <th>Registado por</th>
                  <th>
                    <span className="visually-hidden">Corrigir</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className={r.pending ? 'pending' : undefined}>
                    <td>{shortDate(r.date, true)}</td>
                    {KINDS.map((k) => (
                      <td key={k.kind} className="num">
                        {cell(r, k.kind)}
                      </td>
                    ))}
                    {showDoses && (
                      <td>{r.doses.length ? r.doses.map((d) => `${formatDose(d)} · ${d.medication}`).join('; ') : '—'}</td>
                    )}
                    <td>{recordedByLabel(r, patient.name)}</td>
                    <td>
                      {r.recorded_by === 'professional' && (
                        <button
                          type="button"
                          className="link"
                          aria-label={`Corrigir o registo de ${shortDate(r.date, true)}`}
                          onClick={() => openForm(r)}
                          disabled={busy}
                        >
                          Corrigir
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.some((r) => r.pending) && (
          <p className="muted small">Os registos por confirmar entram no gráfico quando os confirmar nos Relatórios.</p>
        )}
      </section>
    </>
  )
}
