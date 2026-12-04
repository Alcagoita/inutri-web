import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { PatientsError } from '../patients/repository'
import { startDownload } from '../documents/files'
import {
  consentAction,
  consentStatus,
  emptyManual,
  validateManual,
  type ConsentRequest,
  type Consent,
  type ManualForm,
} from './model'
import type { ConsentRepository } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/**
 * Consent on the patient's page (INU-59): the state, and either "Pedir consentimento por email" (with an email)
 * or "Registar consentimento manual" (without one). The warning never blocks the rest of the page.
 */
export function ConsentPanel({
  patient,
  repository,
  today,
  now = () => new Date(),
}: {
  patient: { id: string; name: string; email: string | null }
  repository: ConsentRepository
  today: string
  now?: () => Date
}) {
  const [data, setData] = useState<{ consents: Consent[]; requests: ConsentRequest[] } | null>(null)
  const [form, setForm] = useState<ManualForm | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof ManualForm, string>>>({})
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

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true)
    setNotice(null)
    try {
      await work()
      setForm(null)
      await load()
      setNotice({ text: done })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  function onManual(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const found = validateManual(form, today)
    setErrors(found)
    if (Object.keys(found).length) return
    void run(() => repository.recordManual(patient.id, form), 'Consentimento registado.')
  }

  if (!data) return notice ? <p className="foods-notice error" role="alert">{notice.text}</p> : null

  const status = consentStatus(data.consents, data.requests, now(), today)
  const action = consentAction(patient)
  const first = patient.name.trim().split(/\s+/)[0]

  return (
    <section className={`card consent consent-${status.kind}`} aria-label="Consentimento">
      <div className="consent-line">
        <div>
          <span className={`pill pill-consent-${status.kind}`}>{status.label}</span>
          {status.detail && <span className="muted small"> {status.detail}</span>}
        </div>
        {status.kind === 'recorded' && status.consent.method === 'manual' && (
          <button
            type="button"
            className="link"
            onClick={() =>
              void repository
                .documentLink(status.consent.id)
                .then((url) => (url ? startDownload(url) : setNotice({ text: 'Este consentimento não tem documento anexado.' })))
                .catch((e) => setNotice({ text: message(e), error: true }))
            }
          >
            Ver documento assinado
          </button>
        )}
        {status.kind !== 'recorded' && !form && (
          <div className="form-actions">
            {action === 'email' ? (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => void run(() => repository.request(patient.id), `Pedido enviado para o email de ${first}.`)}
              >
                {status.kind === 'requested' ? 'Pedir outra vez por email' : 'Pedir consentimento por email'}
              </button>
            ) : (
              <button type="button" className="button secondary" onClick={() => setForm(emptyManual(today))}>
                Registar consentimento manual
              </button>
            )}
          </div>
        )}
      </div>
      {status.kind === 'missing' && (
        <p className="muted small">
          {action === 'email'
            ? `${first} recebe um email com o texto e um link para aceitar. Pode continuar a trabalhar entretanto.`
            : `${first} não tem email: registe aqui o consentimento que deu em papel. Pode continuar a trabalhar entretanto.`}
        </p>
      )}
      {form && (
        <form className="consent-form" onSubmit={onManual} noValidate aria-label="Consentimento manual">
          <div className="field">
            <label htmlFor="consent-date">Data do consentimento</label>
            <input id="consent-date" type="date" value={form.accepted_on} onChange={(e) => setForm({ ...form, accepted_on: e.target.value })} />
            {errors.accepted_on && <span className="field-error">{errors.accepted_on}</span>}
          </div>
          <div className="field">
            <label htmlFor="consent-version">Versão do texto</label>
            <input id="consent-version" value={form.text_version} onChange={(e) => setForm({ ...form, text_version: e.target.value })} />
            {errors.text_version && <span className="field-error">{errors.text_version}</span>}
          </div>
          <div className="field">
            <label htmlFor="consent-file">Documento assinado (opcional)</label>
            <input
              id="consent-file"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })}
            />
            <span className="muted small">Fica na parte privada; nunca vai para a app.</span>
            {errors.file && <span className="field-error">{errors.file}</span>}
          </div>
          <div className="form-actions">
            <button type="submit" className="button" disabled={busy}>
              Registar consentimento
            </button>
            <button type="button" className="button secondary" onClick={() => setForm(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
    </section>
  )
}
