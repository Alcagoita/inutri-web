import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  APP_STATUS_LABEL,
  FILTER_LABEL,
  buildRows,
  countBy,
  emptyForm,
  endingLabel,
  feedbackLabel,
  filterPatients,
  formFromPatient,
  groupLabel,
  lisbonToday,
  nextConsultLabel,
  planLabel,
  readEmail,
  sparkPoints,
  validatePatient,
  weightChangeLabel,
  type FormErrors,
  type PatientFilter,
  type PatientForm,
  type PatientRow,
} from './model'
import { PatientsError, type PatientsRepository } from './repository'
import { patientHref } from './summary'

const FILTERS: PatientFilter[] = ['all', 'glp1', 'no-glp1', 'unread', 'ending']
const STATUS_FILTERS: PatientFilter[] = ['app-no_app', 'app-invited', 'app-active', 'app-deactivated']
const ACTIVITY_FILTERS: PatientFilter[] = ['activity-sedentary', 'activity-moderate', 'activity-intense', 'activity-none']

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

function Spark({ values }: { values: number[] }) {
  const points = sparkPoints(values, 90, 24)
  if (!points) return null
  return (
    <svg width="90" height="24" viewBox="0 0 90 24" aria-hidden="true" className="spark">
      <polyline points={points} fill="none" stroke="#1F5135" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type Editing = { mode: 'new' } | { mode: 'edit'; id: string }

export function PatientsPage({
  repository,
  today = lisbonToday(),
}: {
  repository: PatientsRepository | null
  today?: string
}) {
  const [rows, setRows] = useState<PatientRow[] | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PatientFilter>('all')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [form, setForm] = useState<PatientForm>(() => emptyForm(today))
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [errors, setErrors] = useState<FormErrors>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!repository) return
    try {
      const data = await repository.load()
      setRows(buildRows(data.patients, data.plans, data.weights, data.feedback, today, data.consented ? new Set(data.consented) : null))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, today])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => (rows ? filterPatients(rows, query, filter) : []), [rows, query, filter])
  const current = editing?.mode === 'edit' ? rows?.find((r) => r.id === editing.id) ?? null : null

  function openNew() {
    setEditing({ mode: 'new' })
    setForm(emptyForm(today))
    setErrors({})
    setNotice(null)
  }

  function openEdit(row: PatientRow) {
    setEditing({ mode: 'edit', id: row.id })
    setForm(formFromPatient(row))
    setErrors({})
    setInviteEmail('')
    setInviteError(null)
    setNotice(null)
  }

  async function act(action: () => Promise<string>) {
    if (!repository) return
    setBusy(true)
    setNotice(null)
    try {
      setNotice({ text: await action() })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
      await load()
    }
  }

  function onSave(event: FormEvent) {
    event.preventDefault()
    const mode = editing?.mode === 'edit' ? 'edit' : 'new'
    const checked = validatePatient(form, mode, current !== null && current.status !== 'no_app')
    if ('errors' in checked) {
      setErrors(checked.errors)
      return
    }
    setErrors({})
    const draft = checked.draft
    void act(async () => {
      if (editing?.mode === 'edit') {
        await repository!.update(editing.id, draft)
        setEditing(null)
        return `${draft.name}: alterações guardadas.`
      }
      // Creating her sends nothing: she starts without the app (INU-51).
      const id = await repository!.create({ ...draft, first_consult_date: form.first_consult_date })
      setEditing({ mode: 'edit', id })
      return `${draft.name} foi criada, sem app. Pode convidá-la para a app quando quiser.`
    })
  }

  /** "Convidar para a app": asks the email if she has none, then creates her account and sends the code. */
  function onFirstInvite(row: PatientRow) {
    let email = row.email
    if (!email) {
      const typed = readEmail(inviteEmail)
      if (!typed) {
        setInviteError('Escreva um email válido para enviar o convite.')
        return
      }
      email = typed
    }
    setInviteError(null)
    void act(async () => {
      if (!row.email) await repository!.setEmail(row.id, email)
      await repository!.invite(row.id)
      return `Convite enviado para ${email}, com um código de 6 algarismos para entrar na app.`
    })
  }

  function onInvite(row: PatientRow) {
    void act(async () => {
      await repository!.invite(row.id)
      return `Convite reenviado para ${row.email}, com um código novo.`
    })
  }

  function onAccess(row: PatientRow, active: boolean) {
    void act(async () => {
      await repository!.setAccess(row, active)
      return active
        ? `O acesso de ${row.name} à app foi reativado.`
        : `${row.name} deixa de entrar na app. Os dados ficam todos guardados.`
    })
  }

  const field = (key: keyof PatientForm) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `${key}-error` : undefined,
  })
  const fieldError = (key: keyof PatientForm) =>
    errors[key] && (
      <span className="field-error" id={`${key}-error`}>
        {errors[key]}
      </span>
    )

  return (
    <main className="patients">
      <div className="foods-head">
        <div>
          <h1>Pacientes</h1>
          <p className="muted">As suas pacientes e o acesso de cada uma à app.</p>
        </div>
        <div className="foods-actions">
          <button type="button" className="button" onClick={openNew} disabled={!repository}>
            + Criar paciente
          </button>
        </div>
      </div>

      {notice && (
        <p className={`foods-notice${notice.error ? ' error' : ''}`} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      {!repository && <p className="foods-notice error">O servidor ainda não está configurado neste website.</p>}

      <div className="foods-body">
        <section className="foods-list" aria-label="Lista de pacientes">
          <div className="foods-filters">
            <label className="visually-hidden" htmlFor="patient-search">
              Procurar paciente
            </label>
            <input
              id="patient-search"
              type="search"
              placeholder="Procurar paciente"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="chips" role="group" aria-label="Filtrar pacientes">
              {FILTERS.map((f) => (
                <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f === 'all' && rows ? `${FILTER_LABEL[f]} (${rows.length})` : FILTER_LABEL[f]}
                  {f !== 'all' && rows && countBy(rows, f) > 0 ? ` (${countBy(rows, f)})` : ''}
                </button>
              ))}
            </div>
            <div className="chips" role="group" aria-label="Filtrar por estado na app">
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className="chip"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(filter === f ? 'all' : f)}
                >
                  {FILTER_LABEL[f]}
                  {rows && countBy(rows, f) > 0 ? ` (${countBy(rows, f)})` : ''}
                </button>
              ))}
            </div>
            <div className="chips" role="group" aria-label="Filtrar por nível de atividade física">
              {ACTIVITY_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className="chip"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(filter === f ? 'all' : f)}
                >
                  {FILTER_LABEL[f]}
                  {rows && countBy(rows, f) > 0 ? ` (${countBy(rows, f)})` : ''}
                </button>
              ))}
            </div>
          </div>

          {rows === null ? (
            repository && <p className="muted">A carregar…</p>
          ) : shown.length === 0 ? (
            <p className="muted">{rows.length === 0 ? 'Ainda não há pacientes. Crie a primeira.' : 'Nenhuma paciente com este filtro.'}</p>
          ) : (
            <div className="table-scroll">
              <table className="patients-table">
                <thead>
                  <tr>
                    <th>Paciente</th>
                    <th>Grupo</th>
                    <th>Plano</th>
                    <th>Próxima consulta</th>
                    <th>Peso desde o início</th>
                    <th>Último feedback</th>
                    <th>App</th>
                    <th>
                      <span className="visually-hidden">Editar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} aria-selected={current?.id === r.id}>
                      <td>
                        <a className="patient-name" href={patientHref(r.id)}>
                          {r.name}
                        </a>
                        {r.consentMissing && <span className="pill pill-consent-missing">Consentimento por registar</span>}
                      </td>
                      <td>
                        <span className={`pill ${r.on_glp1 ? 'pill-green' : 'pill-plain'}`}>{groupLabel(r.on_glp1)}</span>
                      </td>
                      <td>
                        {planLabel(r.plan)}
                        {r.planEndsInDays !== null && <span className="plan-alert">{endingLabel(r.planEndsInDays)}</span>}
                      </td>
                      <td>{nextConsultLabel(r.next_consult_date, today)}</td>
                      <td>
                        <span className="trend">
                          <Spark values={r.weights} />
                          {weightChangeLabel(r.weights)}
                        </span>
                      </td>
                      <td>{feedbackLabel(r, today)}</td>
                      <td>
                        <span className={`pill pill-${r.status}`}>{APP_STATUS_LABEL[r.status]}</span>
                      </td>
                      <td>
                        <button type="button" className="link" aria-label={`Editar ${r.name}`} onClick={() => openEdit(r)}>
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {editing && (
          <section className="foods-form card" aria-label={editing.mode === 'new' ? 'Criar paciente' : 'Editar paciente'}>
            <h2>{editing.mode === 'new' ? 'Criar paciente' : current?.name}</h2>
            <form onSubmit={onSave} noValidate>
              <div className="field">
                <label htmlFor="patient-name">Nome</label>
                <input id="patient-name" autoComplete="off" {...field('name')} />
                {fieldError('name')}
              </div>
              <div className="field">
                <label htmlFor="patient-email">
                  {editing.mode === 'new' || current?.status === 'no_app' ? 'Email (opcional)' : 'Email'}
                </label>
                <input
                  id="patient-email"
                  type="email"
                  autoComplete="off"
                  disabled={editing.mode === 'edit' && current !== null && current.status !== 'no_app' && current.status !== 'invited'}
                  {...field('email')}
                />
                {fieldError('email')}
                {editing.mode === 'new' && (
                  <span className="muted small">Só é preciso para a convidar para a app, que pode fazer mais tarde.</span>
                )}
              </div>
              <fieldset className="supermarkets" aria-describedby={errors.group ? 'group-error' : undefined}>
                <legend>Grupo</legend>
                {(['glp1', 'no-glp1'] as const).map((g) => (
                  <label key={g} className="check">
                    <input
                      type="radio"
                      name="group"
                      value={g}
                      checked={form.group === g}
                      onChange={() => setForm((f) => ({ ...f, group: g }))}
                    />
                    {groupLabel(g === 'glp1')}
                  </label>
                ))}
                {fieldError('group')}
              </fieldset>
              {editing.mode === 'new' && (
                <div className="field">
                  <label htmlFor="patient-first">Data da consulta</label>
                  <input id="patient-first" type="date" {...field('first_consult_date')} />
                  {fieldError('first_consult_date')}
                  <span className="muted small">A próxima consulta marca-se na página da paciente.</span>
                </div>
              )}
              <div className="form-actions">
                <button type="submit" className="button" disabled={busy}>
                  {editing.mode === 'new' ? 'Criar paciente' : 'Guardar'}
                </button>
                <button type="button" className="button secondary" onClick={() => setEditing(null)} disabled={busy}>
                  {editing.mode === 'new' ? 'Cancelar' : 'Fechar'}
                </button>
              </div>
            </form>

            {current && (
              <div className="access">
                <h3>Acesso à app</h3>
                <p>
                  <span className={`pill pill-${current.status}`}>{APP_STATUS_LABEL[current.status]}</span>
                </p>
                {current.status === 'no_app' && (
                  <>
                    <p className="muted small">
                      Esta paciente é acompanhada sem a app. Se quiser a app, o convite cria a conta e envia um código de 6 algarismos por email.
                    </p>
                    {!current.email && (
                      <div className="field">
                        <label htmlFor="invite-email">Email para o convite</label>
                        <input
                          id="invite-email"
                          type="email"
                          autoComplete="off"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          aria-invalid={inviteError ? true : undefined}
                          aria-describedby={inviteError ? 'invite-email-error' : undefined}
                        />
                        {inviteError && (
                          <span className="field-error" id="invite-email-error">
                            {inviteError}
                          </span>
                        )}
                      </div>
                    )}
                    <button type="button" className="button" onClick={() => onFirstInvite(current)} disabled={busy}>
                      Convidar para a app
                    </button>
                  </>
                )}
                {current.status === 'invited' && (
                  <>
                    <p className="muted small">
                      A paciente escreve na app o código de 6 algarismos do email para escolher a palavra-passe.
                    </p>
                    <button type="button" className="button secondary" onClick={() => onInvite(current)} disabled={busy}>
                      Reenviar convite
                    </button>
                  </>
                )}
                {current.status !== 'no_app' && (
                  <>
                    {current.status !== 'deactivated' ? (
                      <button type="button" className="button secondary" onClick={() => onAccess(current, false)} disabled={busy}>
                        Desativar acesso
                      </button>
                    ) : (
                      <button type="button" className="button secondary" onClick={() => onAccess(current, true)} disabled={busy}>
                        Reativar acesso
                      </button>
                    )}
                    <p className="muted small">
                      Desativar: a paciente deixa de entrar na app. Os dados ficam todos guardados e o acesso pode ser reativado.
                    </p>
                  </>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  )
}
