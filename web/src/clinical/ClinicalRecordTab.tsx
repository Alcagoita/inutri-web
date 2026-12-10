import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BMI_CLASS_LABEL, bmiClass, listPt, oneDecimal, weightReference } from '../needs/model'
import { shortDate } from '../patients/model'
import { patientHref } from '../patients/summary'
import { PatientsError } from '../patients/repository'
import {
  ACCEPT,
  SEX_LABEL,
  TEXT_FIELDS,
  age,
  checkFile,
  nameFromFile,
  readHeight,
  readWeight,
  recordToForm,
  validateRecord,
  type ClinicalAttachment,
  type ClinicalRecord,
  type RecordErrors,
  type RecordForm,
} from './model'
import type { ClinicalRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

function startDownload(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** The lock badge: the record never reaches the app. */
export function PrivateBadge() {
  return (
    <span className="private-badge">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      Privada · nunca aparece na app
    </span>
  )
}

/**
 * The "Peso ideal e peso ajustado" window (INU-88): worked out from what is typed in the record, before saving, to help
 * choose the target weight. Same formulas as the "Cálculos" tab. Nothing is stored.
 */
export function WeightReferenceWindow({ form }: { form: Pick<RecordForm, 'height_cm' | 'sex' | 'initial_weight_kg'> }) {
  const r = weightReference({ height_cm: readHeight(form.height_cm), sex: form.sex || null, initial_weight_kg: readWeight(form.initial_weight_kg) })
  return (
    <section className="card" aria-labelledby="cr-weights">
      <h3 id="cr-weights">Peso ideal e peso ajustado</h3>
      {'missing' in r ? (
        <p className="muted small">Para calcular, falta preencher {listPt(r.missing)}.</p>
      ) : (
        <>
          <dl className="needs-results">
            <div>
              <dt>Peso ideal (IMC 22)</dt>
              <dd>{oneDecimal(r.ideal)} kg</dd>
            </div>
            <div>
              <dt>Intervalo saudável (IMC 18,5–24,9)</dt>
              <dd>
                {oneDecimal(r.range[0])}–{oneDecimal(r.range[1])} kg
              </dd>
            </div>
            <div>
              <dt>Peso ajustado (25%)</dt>
              <dd>
                {oneDecimal(r.adjusted)} kg · {r.usesAdjusted ? 'usado (IMC ≥ 30)' : 'não usado (IMC abaixo de 30)'}
              </dd>
            </div>
          </dl>
          <p className="muted small">
            IMC com o peso inicial: {oneDecimal(r.bmi)} kg/m² · {BMI_CLASS_LABEL[bmiClass(r.bmi)]}. Valores de referência, iguais aos do
            separador Cálculos.
          </p>
        </>
      )}
    </section>
  )
}

/**
 * The private clinical record (INU-11): personal and clinical data from the first consult and clinical attachments.
 * The notes of each consult are in the "Consultas" tab (INU-91). Only the patient's professional sees it; it never
 * reaches the app. Works for every app status.
 */
export function ClinicalRecordTab({
  patient,
  repository,
  today,
  onSaved,
  download = startDownload,
}: {
  patient: { id: string; name: string; first_consult_date: string }
  repository: ClinicalRepository
  today: string
  /** Called after saving the record, so the page header shows a changed name. */
  onSaved?: () => void
  download?: (url: string) => void
}) {
  const [loaded, setLoaded] = useState<{ record: ClinicalRecord | null; attachments: ClinicalAttachment[] } | null>(null)
  const [form, setForm] = useState<RecordForm | null>(null)
  const [errors, setErrors] = useState<RecordErrors>({})
  const [attaching, setAttaching] = useState<{ file: File | null; name: string; error?: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    async (keepForm = false) => {
      try {
        const data = await repository.load(patient.id)
        setLoaded(data)
        if (!keepForm) setForm(recordToForm(patient.name, data.record))
      } catch (e) {
        setNotice({ text: message(e), error: true })
      }
    },
    [repository, patient.id, patient.name],
  )

  useEffect(() => {
    void load()
  }, [load])

  async function act(work: () => Promise<void>, done: string, keepForm = true) {
    setBusy(true)
    setNotice(null)
    try {
      await work()
      await load(keepForm)
      setNotice({ text: done })
      return true
    } catch (e) {
      setNotice({ text: message(e), error: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onSaveRecord(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const result = validateRecord(form, today)
    if ('errors' in result) {
      setErrors(result.errors)
      setNotice({ text: 'Há campos por corrigir na ficha.', error: true })
      return
    }
    setErrors({})
    if (await act(() => repository.saveRecord(patient.id, result.name, result.record), 'Ficha guardada.', false)) onSaved?.()
  }

  async function onAttach(event: FormEvent) {
    event.preventDefault()
    if (!attaching) return
    const problem = checkFile(attaching.file) ?? (attaching.name.trim() ? null : 'Dê um nome ao documento.')
    if (problem) {
      setAttaching({ ...attaching, error: problem })
      return
    }
    if (await act(() => repository.attach(patient.id, attaching.file!, attaching.name), 'Documento anexado.')) setAttaching(null)
  }

  async function onDownload(a: ClinicalAttachment) {
    try {
      download(await repository.link(a))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }

  if (!loaded || !form)
    return notice ? (
      <p className="foods-notice error" role="alert">
        {notice.text}
      </p>
    ) : (
      <p className="muted">A carregar…</p>
    )

  const field = (key: keyof RecordForm) => ({
    id: `cr-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
    'aria-invalid': errors[key] ? true : undefined,
  })
  const fieldError = (key: keyof RecordForm) => errors[key] && <span className="field-error">{errors[key]}</span>
  const years = age(form.birth_date, today)

  return (
    <div className="clinical">
      <div className="clinical-head">
        <h2>Ficha clínica · {patient.name}</h2>
        <PrivateBadge />
      </div>
      <p className="muted small">
        Só a nutricionista vê esta ficha. Fica guardada no servidor europeu e nunca é enviada para a app.
      </p>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <div className="clinical-grid">
        <form className="clinical-record" onSubmit={onSaveRecord} noValidate aria-label="Ficha clínica">
          <section className="card" aria-labelledby="cr-personal">
            <div className="clinical-section-head">
              <h3 id="cr-personal">Dados pessoais</h3>
              <span className="muted small">Primeira consulta · {shortDate(patient.first_consult_date, true)}</span>
            </div>
            <div className="clinical-fields">
              <div className="field">
                <label htmlFor="cr-name">Nome completo</label>
                <input {...field('name')} />
                {fieldError('name')}
              </div>
              <div className="field">
                <label htmlFor="cr-birth_date">Data de nascimento{years !== null && years >= 0 ? ` (${years} anos)` : ''}</label>
                <input type="date" max={today} {...field('birth_date')} />
                {fieldError('birth_date')}
              </div>
              <div className="field">
                <label htmlFor="cr-sex">Género</label>
                <select {...field('sex')}>
                  <option value="">Por definir</option>
                  {(['female', 'male'] as const).map((s) => (
                    <option key={s} value={s}>
                      {SEX_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cr-profession">Profissão</label>
                <input {...field('profession')} />
              </div>
              <div className="field">
                <label htmlFor="cr-phone">Telefone</label>
                <input type="tel" {...field('phone')} />
                {fieldError('phone')}
              </div>
              <div className="field">
                <label htmlFor="cr-height_cm">Altura (cm)</label>
                <input inputMode="decimal" {...field('height_cm')} />
                {fieldError('height_cm')}
              </div>
              <div className="field">
                <label htmlFor="cr-initial_weight_kg">Peso inicial (kg)</label>
                <input inputMode="decimal" {...field('initial_weight_kg')} />
                {fieldError('initial_weight_kg')}
              </div>
              <div className="field">
                <label htmlFor="cr-target_weight_kg">Peso objetivo (kg)</label>
                <input inputMode="decimal" {...field('target_weight_kg')} />
                {fieldError('target_weight_kg')}
              </div>
              <div className="field">
                <label htmlFor="cr-doctor">Médico que acompanha</label>
                <input {...field('doctor')} />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="cr-clinical">
            <div className="clinical-section-head">
              <h3 id="cr-clinical">Dados clínicos</h3>
              <span className="muted small">Preenchidos na primeira consulta, atualizáveis</span>
            </div>
            <div className="clinical-texts">
              {TEXT_FIELDS.map((f) => (
                <div className="field" key={f.key}>
                  <label htmlFor={`cr-${f.key}`}>{f.label}</label>
                  <textarea rows={f.rows} {...field(f.key)} />
                </div>
              ))}
            </div>
            <div className="form-actions">
              <button type="submit" className="button" disabled={busy}>
                Guardar ficha
              </button>
            </div>
          </section>
        </form>

        <div className="clinical-side">
          <WeightReferenceWindow form={form} />

          <section className="card" aria-labelledby="cr-notes">
            <h3 id="cr-notes">Notas de consulta</h3>
            <p className="muted small">
              As notas de cada consulta estão no separador <a href={patientHref(patient.id, 'consultas')}>Consultas</a>.
            </p>
          </section>

          <section className="card" aria-labelledby="cr-files">
            <h3 id="cr-files">Documentos clínicos</h3>
            {loaded.attachments.length === 0 ? (
              <p className="muted small">Ainda sem documentos anexados (por exemplo, análises).</p>
            ) : (
              <ul className="attachments">
                {loaded.attachments.map((a) => (
                  <li key={a.id}>
                    <span className="doc-name">{a.name}</span>
                    <span className="note-actions">
                      <button type="button" className="link" aria-label={`Descarregar ${a.name}`} onClick={() => void onDownload(a)}>
                        Descarregar
                      </button>
                      {removing === a.id ? (
                        <>
                          <button
                            type="button"
                            className="link"
                            disabled={busy}
                            onClick={async () => {
                              if (await act(() => repository.removeAttachment(a), 'Anexo retirado.')) setRemoving(null)
                            }}
                          >
                            Retirar mesmo
                          </button>
                          <button type="button" className="link" onClick={() => setRemoving(null)}>
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button type="button" className="link" aria-label={`Retirar ${a.name}`} onClick={() => setRemoving(a.id)}>
                          Retirar
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {attaching ? (
              <form className="note-form" onSubmit={onAttach} noValidate aria-label="Anexar documento clínico">
                <div className="field">
                  <label htmlFor="cr-file">Ficheiro (PDF ou imagem, até 10 MB)</label>
                  <input
                    id="cr-file"
                    type="file"
                    accept={ACCEPT}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null
                      setAttaching({ file, name: attaching.name || (file ? nameFromFile(file.name) : ''), error: undefined })
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cr-file-name">Nome</label>
                  <input id="cr-file-name" value={attaching.name} onChange={(e) => setAttaching({ ...attaching, name: e.target.value, error: undefined })} />
                </div>
                {attaching.error && <span className="field-error">{attaching.error}</span>}
                <div className="form-actions">
                  <button type="submit" className="button" disabled={busy}>
                    Anexar
                  </button>
                  <button type="button" className="button secondary" onClick={() => setAttaching(null)} disabled={busy}>
                    Cancelar
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <button type="button" className="button secondary" onClick={() => setAttaching({ file: null, name: '' })}>
                  Anexar documento clínico
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
