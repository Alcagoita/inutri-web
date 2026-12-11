import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ACTIVITY_LEVELS, ACTIVITY_LEVEL_LABEL, groupLabel, lisbonToday, readActivityLevel, shortDate } from './model'
import { PatientsError } from './repository'
import type { PatientRepository } from './patientRepository'
import { ClinicalRecordTab } from '../clinical/ClinicalRecordTab'
import type { ClinicalRepository } from '../clinical/repository'
import { Evolution } from '../measures/Evolution'
import type { MeasureRepository } from '../measures/repository'
import { PlanSheet } from '../plans/PlanSheet'
import { ConsentPanel } from '../consent/ConsentPanel'
import type { ConsentRepository } from '../consent/repository'
import { DataRequestsPanel } from '../privacy/DataRequestsPanel'
import type { DataRequestsRepository } from '../privacy/repository'
import type { PlanRepository } from '../plans/repository'
import { PatientDocuments } from '../documents/PatientDocuments'
import type { DocumentRepository } from '../documents/repository'
import { NeedsTab } from '../needs/NeedsTab'
import { ConsultsTab } from '../consults/ConsultsTab'
import type { ConsultRepository } from '../consults/repository'
import type { NeedsRepository } from '../needs/repository'
import type { ProfileRepository } from '../profile/repository'
import {
  TABS,
  patientHref,
  planLine,
  statusLine,
  summaryCards,
  validateConsults,
  type ConsultForm,
  type PatientPageData,
  type PatientTab,
} from './summary'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** A patient's page (INU-8): header, consult dates, the tabs and the summary. Works for every app status. */
export function PatientPage({
  id,
  tab,
  repository,
  clinical = null,
  consults = null,
  measures = null,
  plans = null,
  documents = null,
  needs = null,
  consent = null,
  dataRequests = null,
  professional = null,
  profile = null,
  today = lisbonToday(),
}: {
  id: string
  tab: PatientTab
  repository: PatientRepository | null
  /** The private clinical record (INU-11). */
  clinical?: ClinicalRepository | null
  /** Consult notes, goals and their review (INU-91). */
  consults?: ConsultRepository | null
  /** Measurements and doses (INU-13). */
  measures?: MeasureRepository | null
  /** The plan sheet's data (INU-10). */
  plans?: PlanRepository | null
  /** The document library (INU-12). */
  documents?: DocumentRepository | null
  /** The nutrition-needs calculations (INU-78). */
  needs?: NeedsRepository | null
  /** Consent: asked by email, or recorded by hand without an email (INU-59). */
  consent?: ConsentRepository | null
  /** Requests for a copy of her data or to delete her account, sent from the app (INU-22). */
  dataRequests?: DataRequestsRepository | null
  /** The signed-in professional's name, for the printed plan (INU-52). */
  professional?: string | null
  /** Her licence number, phone and email, for the plan PDF (INU-83). */
  profile?: ProfileRepository | null
  today?: string
}) {
  const [data, setData] = useState<PatientPageData | null | undefined>(undefined)
  const [form, setForm] = useState<ConsultForm>({ first_consult_date: '', next_consult_date: '' })
  const [errors, setErrors] = useState<Partial<Record<keyof ConsultForm, string>>>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const [savingLevel, setSavingLevel] = useState(false)

  const load = useCallback(async () => {
    if (!repository) return
    try {
      const loaded = await repository.load(id)
      setData(loaded)
      if (loaded)
        setForm({
          first_consult_date: loaded.patient.first_consult_date,
          next_consult_date: loaded.patient.next_consult_date ?? '',
        })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, id])

  useEffect(() => {
    void load()
  }, [load])

  async function onSave(event: FormEvent) {
    event.preventDefault()
    const checked = validateConsults(form)
    if ('errors' in checked) {
      setErrors(checked.errors)
      return
    }
    setErrors({})
    setBusy(true)
    setNotice(null)
    try {
      await repository!.saveConsults(id, checked.dates)
      setNotice({ text: 'Datas das consultas guardadas.' })
      await load()
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  /** Saved as soon as it changes, whatever her app status (INU-68). */
  async function onActivityLevel(value: string) {
    const level = readActivityLevel(value)
    if (level === undefined || !data) return
    const before = data.patient.activity_level
    setData({ ...data, patient: { ...data.patient, activity_level: level } })
    setSavingLevel(true)
    setNotice(null)
    try {
      await repository!.saveActivityLevel(id, level)
      setNotice({ text: 'Nível de atividade física guardado.' })
    } catch (e) {
      setData((d) => (d ? { ...d, patient: { ...d.patient, activity_level: before } } : d))
      setNotice({ text: message(e), error: true })
    } finally {
      setSavingLevel(false)
    }
  }

  const back = (
    <a className="back" href="#/pacientes">
      ← Pacientes
    </a>
  )

  if (!repository)
    return (
      <main className="patient">
        {back}
        <p className="foods-notice error">O servidor ainda não está configurado neste website.</p>
      </main>
    )

  if (data === undefined)
    return (
      <main className="patient">
        {back}
        {notice ? (
          <p className="foods-notice error" role="alert">
            {notice.text}
          </p>
        ) : (
          <p className="muted">A carregar…</p>
        )}
      </main>
    )

  if (data === null)
    return (
      <main className="patient">
        {back}
        <p className="foods-notice error" role="alert">
          Não encontrámos esta paciente entre as suas.
        </p>
      </main>
    )

  const p = data.patient
  const field = (key: keyof ConsultForm) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `${key}-error` : undefined,
  })
  const fieldError = (key: keyof ConsultForm) =>
    errors[key] && (
      <span className="field-error" id={`${key}-error`}>
        {errors[key]}
      </span>
    )

  return (
    <main className="patient">
      {back}
      <header className="patient-head card">
        <div className="patient-id">
          <h1>{p.name}</h1>
          <ul className="patient-facts" aria-label="Sobre a paciente">
            <li>
              <span className={`pill ${p.on_glp1 ? 'pill-green' : 'pill-plain'}`}>{groupLabel(p.on_glp1)}</span>
            </li>
            <li>{planLine(data.plans, today)}</li>
            <li>
              App: <span className={`pill pill-${p.status}`}>{statusLine(p, today)}</span>
            </li>
            <li>Próxima consulta · {p.next_consult_date ? shortDate(p.next_consult_date, true) : 'por marcar'}</li>
          </ul>
        </div>
        <form className="consults" onSubmit={onSave} noValidate aria-label="Consultas">
          <div className="field">
            <label htmlFor="first-consult">Primeira consulta</label>
            <input id="first-consult" type="date" required {...field('first_consult_date')} />
            {fieldError('first_consult_date')}
          </div>
          <div className="field">
            <label htmlFor="next-consult">Próxima consulta</label>
            <input id="next-consult" type="date" {...field('next_consult_date')} />
            {fieldError('next_consult_date')}
          </div>
          <button type="submit" className="button secondary" disabled={busy}>
            Guardar datas
          </button>
        </form>
        <div className="field activity-level">
          <label htmlFor="activity-level">Nível de atividade física</label>
          <select
            id="activity-level"
            value={p.activity_level ?? ''}
            disabled={savingLevel}
            onChange={(e) => void onActivityLevel(e.target.value)}
          >
            <option value="">Por definir</option>
            {ACTIVITY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {ACTIVITY_LEVEL_LABEL[level]}
              </option>
            ))}
          </select>
        </div>
      </header>

      {consent && <ConsentPanel patient={p} repository={consent} today={today} />}
      {dataRequests && <DataRequestsPanel patientId={p.id} repository={dataRequests} today={today} />}

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <nav className="tabs" aria-label="Separadores da paciente">
        {TABS.map((t) => (
          <a key={t.id} href={patientHref(p.id, t.id)} aria-current={t.id === tab ? 'page' : undefined}>
            {t.label}
          </a>
        ))}
      </nav>

      {tab === 'resumo' ? (
        <>
          <section className="summary" aria-label="Resumo">
            {summaryCards(data, today).map((c) => (
              <article key={c.title} className="summary-card card">
                <h2>{c.title}</h2>
                <p className="summary-value">
                  {c.value}
                  {c.aside && <span className="summary-aside">{c.aside}</span>}
                </p>
                <p className="muted small">{c.note}</p>
              </article>
            ))}
          </section>
          {measures && <Evolution patient={p} repository={measures} today={today} onSaved={() => void load()} />}
        </>
      ) : tab === 'plano' ? (
        plans ? (
          <PlanSheet
            patient={p}
            repository={plans}
            today={today}
            professional={professional}
            needs={needs}
            profile={profile}
            onSaved={() => void load()}
          />
        ) : (
          <section className="card" aria-label="Plano">
            <p className="muted">O plano não está disponível sem ligação ao servidor.</p>
          </section>
        )
      ) : tab === 'documentos' ? (
        documents ? (
          <PatientDocuments patient={p} repository={documents} />
        ) : (
          <section className="card" aria-label="Documentos">
            <p className="muted">Os documentos não estão disponíveis sem ligação ao servidor.</p>
          </section>
        )
      ) : tab === 'consultas' ? (
        consults ? (
          <ConsultsTab patient={p} repository={consults} today={today} />
        ) : (
          <section className="card" aria-label="Consultas">
            <p className="muted">As consultas não estão disponíveis sem ligação ao servidor.</p>
          </section>
        )
      ) : tab === 'calculos' ? (
        needs ? (
          <NeedsTab patient={p} repository={needs} today={today} />
        ) : (
          <section className="card" aria-label="Cálculos">
            <p className="muted">Os cálculos não estão disponíveis sem ligação ao servidor.</p>
          </section>
        )
      ) : clinical ? (
        <ClinicalRecordTab patient={p} repository={clinical} today={today} onSaved={() => void load()} />
      ) : (
        <section className="card" aria-label="Ficha clínica">
          <p className="muted">A ficha clínica não está disponível sem ligação ao servidor.</p>
        </section>
      )}
    </main>
  )
}
