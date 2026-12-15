import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { APP_STATUS_LABEL, lisbonToday } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  appointmentForm,
  appointmentsOn,
  consultsHref,
  dayLabel,
  decisionNotice,
  durationLabel,
  lisbonInstant,
  lisbonParts,
  locationLabel,
  minutesBetween,
  needsPatient,
  pendingRequests,
  priceLabel,
  publicDecisionNotice,
  samePatient,
  stepDate,
  validateAppointment,
  viewDays,
  viewRange,
  viewTitle,
  type AgendaView,
  type Appointment,
  type AppointmentForm,
  type PublicRequest,
} from './model'
import type { AgendaData, AgendaRepository } from './repository'
import { HOURS_HREF } from './OpenHoursPage'
import { WAITLIST_HREF } from './WaitlistPage'
import { MESSAGE_MAX, NEW_PATIENT, type Decision } from '../../../supabase/functions/_shared/appointments'
import { TimeField } from '../time/TimeField'

export const SETTINGS_HREF = '#/agenda/definicoes'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** The contacts and the note of a request from the public page (INU-98). */
function RequestContacts({ request }: { request: PublicRequest }) {
  return (
    <p className="small">
      Pedido da página pública · <a href={`mailto:${request.email}`}>{request.email}</a> · {request.phone}
      {request.note && (
        <>
          <br />
          Nota: {request.note}
        </>
      )}
    </p>
  )
}

type Editing = { mode: 'new' } | { mode: 'edit'; appointment: Appointment }

/** The website's home page (INU-95): the day (by default) or the week, and booking by hand. */
export function AgendaPage({ repository, today = lisbonToday() }: { repository: AgendaRepository | null; today?: string }) {
  const [view, setView] = useState<AgendaView>('dia')
  const [date, setDate] = useState(today)
  const [data, setData] = useState<AgendaData | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [form, setForm] = useState<AppointmentForm | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof AppointmentForm, string>>>({})
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [declining, setDeclining] = useState<{ id: string; where: string; text: string } | null>(null)
  /** The public request being approved, with the record chosen for it (INU-98). */
  const [linking, setLinking] = useState<{ id: string; where: string; patient: string } | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => viewRange(view, date), [view, date])

  const reload = useCallback(async () => {
    if (!repository) return
    try {
      setData(await repository.load(range.from, range.to))
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository, range])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!repository) return <main className="agenda"><p className="notice">Servidor por configurar.</p></main>

  const types = data?.types ?? []
  const locations = data?.locations ?? []
  const patients = data?.patients ?? []
  const appointments = data?.appointments ?? []
  // The repository reads only requests that have not ended; here, from the start of today, so tests stay fixed.
  const requests = pendingRequests(data?.requests ?? [], new Date(lisbonInstant(today, '00:00')))
  const ready = types.some((t) => t.active) && locations.some((l) => l.active)

  function open(next: Editing) {
    setEditing(next)
    setErrors({})
    setNotice(null)
    setCancelling(null)
    setForm(appointmentForm(date, types, locations, next.mode === 'edit' ? next.appointment : undefined))
  }

  function close() {
    setEditing(null)
    setForm(null)
    setErrors({})
  }

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true)
    try {
      await action()
      setNotice({ text: done })
      await reload()
      return true
    } catch (e) {
      setNotice({ text: message(e), error: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onSave(event: FormEvent) {
    event.preventDefault()
    if (!form || !editing || !repository) return
    const editingAppointment = editing.mode === 'edit' ? editing.appointment : undefined
    const result = validateAppointment(form, { types, locations, appointments, editing: editingAppointment })
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    setErrors({})
    const { date: d, time } = lisbonParts(result.draft.starts_at)
    const ok = editingAppointment
      ? await run(() => repository.move(editingAppointment.id, result.draft), `Consulta mudada para ${dayLabel(d)}, às ${time}.`)
      : await run(() => repository.book(result.draft), `Consulta marcada para ${dayLabel(d)}, às ${time}.`)
    if (ok) {
      close()
      // Show the day of the booking.
      setDate(d)
    }
  }

  async function onCancel(id: string) {
    if (!repository) return
    const ok = await run(() => repository.cancel(id), 'Consulta desmarcada.')
    if (ok) setCancelling(null)
  }

  async function onDecide(a: Appointment, decision: Decision) {
    if (!repository) return
    const isPublic = needsPatient(a)
    const patient = isPublic && decision === 'confirmed' ? linking?.patient : undefined
    setBusy(true)
    try {
      const text = decision === 'declined' ? declining?.text.trim() || null : null
      const { emailSent } = patient
        ? await repository.decide(a.id, decision, text, patient)
        : await repository.decide(a.id, decision, text)
      setNotice({
        text: isPublic
          ? publicDecisionNotice(decision, emailSent, {
              created: patient === NEW_PATIENT,
              online: locations.find((l) => l.id === a.location_id)?.kind === 'online',
            })
          : decisionNotice(decision, emailSent),
      })
      setDeclining(null)
      setLinking(null)
      await reload()
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  /**
   * Approve, or decline with an optional message that only the app shows. A public request (INU-98) has no app, so no
   * message, and is approved with a new record or one she already has.
   */
  function decide(a: Appointment, where: string) {
    const isPublic = needsPatient(a)
    if (linking?.id === a.id && linking.where === where)
      return (
        <div className="decline">
          <div className="field">
            <label htmlFor={`link-${where}-${a.id}`}>Ficha da paciente</label>
            <select
              id={`link-${where}-${a.id}`}
              value={linking.patient}
              onChange={(e) => setLinking({ ...linking, patient: e.target.value })}
            >
              <option value={NEW_PATIENT}>Criar uma ficha nova para {a.request?.name}</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.email ? `${p.name} (${p.email})` : p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-actions">
            <button type="button" className="button" onClick={() => void onDecide(a, 'confirmed')} disabled={busy}>
              {linking.patient === NEW_PATIENT ? 'Aprovar e criar a ficha' : 'Aprovar e associar'}
            </button>
            <button type="button" className="link" onClick={() => setLinking(null)} disabled={busy}>
              Não
            </button>
          </div>
        </div>
      )
    if (declining?.id === a.id && declining.where === where)
      return (
        <div className="decline">
          {isPublic ? (
            <p className="small">Recusar este pedido? A pessoa recebe a resposta por email.</p>
          ) : (
            <div className="field">
              <label htmlFor={`decline-${where}-${a.id}`}>Mensagem para a paciente (opcional, só aparece na app)</label>
              <textarea
                id={`decline-${where}-${a.id}`}
                rows={2}
                maxLength={MESSAGE_MAX}
                value={declining.text}
                onChange={(e) => setDeclining({ ...declining, text: e.target.value })}
              />
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="button secondary" onClick={() => void onDecide(a, 'declined')} disabled={busy}>
              Recusar o pedido
            </button>
            <button type="button" className="link" onClick={() => setDeclining(null)} disabled={busy}>
              Não
            </button>
          </div>
        </div>
      )
    return (
      <>
        <button
          type="button"
          className="button"
          onClick={() => {
            if (!isPublic || !a.request) return void onDecide(a, 'confirmed')
            setDeclining(null)
            setLinking({ id: a.id, where, patient: samePatient(a.request, patients)?.id ?? NEW_PATIENT })
          }}
          disabled={busy}
        >
          Aprovar
        </button>
        <button type="button" className="button secondary" onClick={() => (setDeclining({ id: a.id, where, text: '' }), setLinking(null), setCancelling(null))} disabled={busy}>
          Recusar
        </button>
      </>
    )
  }

  const set = (field: keyof AppointmentForm) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, [field]: e.target.value } : f))

  const editingAppointment = editing?.mode === 'edit' ? editing.appointment : undefined

  function card(a: Appointment) {
    const patient = patients.find((p) => p.id === a.patient_id)
    const who = patient?.name ?? a.request?.name ?? 'Pedido sem paciente'
    const type = types.find((t) => t.id === a.consult_type_id)
    const location = locations.find((l) => l.id === a.location_id)
    const start = lisbonParts(a.starts_at).time
    const end = lisbonParts(a.ends_at).time
    return (
      <li key={a.id} className="appointment" aria-label={`${start} ${who}`}>
        <p className="appointment-time">
          {start}–{end}
          {a.status === 'requested' && <span className="pill pill-invited">Pedido</span>}
        </p>
        <p className="appointment-who">
          {who}
          {patient && patient.status !== 'active' && <span className="muted small"> · {APP_STATUS_LABEL[patient.status]}</span>}
        </p>
        <p className="small">
          {type?.name ?? '—'} · {durationLabel(minutesBetween(a.starts_at, a.ends_at))} · {priceLabel(a.price_eur)}
        </p>
        <p className="small">
          {locationLabel(location)}
          {location?.kind === 'online' && location.meeting_url && (
            <>
              {' · '}
              <a href={location.meeting_url} target="_blank" rel="noopener noreferrer">
                Abrir a sala
              </a>
            </>
          )}
        </p>
        {needsPatient(a) && a.request && <RequestContacts request={a.request} />}
        <div className="form-actions">
          {a.status === 'requested' && (a.patient_id || a.request) && decide(a, 'agenda')}
          {a.patient_id && (
            <a className="link" href={consultsHref(a.patient_id)}>
              Notas e objetivos
            </a>
          )}
          {a.status === 'confirmed' && a.patient_id && (
            <button type="button" className="link" onClick={() => open({ mode: 'edit', appointment: a })} disabled={busy}>
              Mudar
            </button>
          )}
          {cancelling === a.id ? (
            <span className="confirm">
              Desmarcar esta consulta?{' '}
              <button type="button" className="link" onClick={() => void onCancel(a.id)} disabled={busy}>
                Sim, desmarcar
              </button>
              <button type="button" className="link" onClick={() => setCancelling(null)} disabled={busy}>
                Não
              </button>
            </span>
          ) : (
            a.status === 'confirmed' && (
              <button type="button" className="link" onClick={() => setCancelling(a.id)} disabled={busy}>
                Desmarcar
              </button>
            )
          )}
        </div>
      </li>
    )
  }

  const days = viewDays(view, date)

  return (
    <main className="agenda">
      <div className="section-head">
        <div>
          <h1>Agenda</h1>
          <p className="muted">{viewTitle(view, date)}</p>
        </div>
        <div className="form-actions">
          <div className="chips" role="group" aria-label="Vista">
            <button type="button" className="chip" aria-pressed={view === 'dia'} onClick={() => setView('dia')}>
              Dia
            </button>
            <button type="button" className="chip" aria-pressed={view === 'semana'} onClick={() => setView('semana')}>
              Semana
            </button>
          </div>
          <button type="button" className="button secondary" onClick={() => setDate(stepDate(view, date, -1))} aria-label={view === 'dia' ? 'Dia anterior' : 'Semana anterior'}>
            ←
          </button>
          <button type="button" className="button secondary" onClick={() => setDate(today)}>
            Hoje
          </button>
          <button type="button" className="button secondary" onClick={() => setDate(stepDate(view, date, 1))} aria-label={view === 'dia' ? 'Dia seguinte' : 'Semana seguinte'}>
            →
          </button>
          <button type="button" className="button" onClick={() => open({ mode: 'new' })} disabled={!data || !ready || busy}>
            Marcar consulta
          </button>
          <a className="link" href={HOURS_HREF}>
            Horários abertos
          </a>
          <a className="link" href={WAITLIST_HREF}>
            Lista de espera
          </a>
          <a className="link" href={SETTINGS_HREF}>
            Tipos de consulta e locais
          </a>
        </div>
      </div>

      {notice && (
        <p className={notice.error ? 'notice notice-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      {data && !ready && (
        <p className="notice">
          Para marcar consultas, crie primeiro um tipo de consulta e um local em{' '}
          <a href={SETTINGS_HREF}>Tipos de consulta e locais</a>.
        </p>
      )}

      {requests.length > 0 && (
        <section className="card requests" aria-label="Pedidos por aprovar">
          <h2>Pedidos por aprovar ({requests.length})</h2>
          <ul className="settings-list">
            {requests.map((a) => {
              const who = patients.find((p) => p.id === a.patient_id)?.name ?? a.request?.name
              const type = types.find((t) => t.id === a.consult_type_id)
              const { date: d, time } = lisbonParts(a.starts_at)
              return (
                <li key={a.id} aria-label={`Pedido de ${who ?? 'paciente'}, ${dayLabel(d)}, ${time}`}>
                  <span>
                    <strong>{who ?? '—'}</strong> · {dayLabel(d)}, {time}–{lisbonParts(a.ends_at).time}
                    <br />
                    <span className="small">
                      {type?.name ?? '—'} · {locationLabel(locations.find((l) => l.id === a.location_id))}
                    </span>
                    {needsPatient(a) && a.request && <RequestContacts request={a.request} />}
                  </span>
                  <span className="form-actions">
                    {decide(a, 'list')}
                    <button type="button" className="link" onClick={() => (setView('dia'), setDate(d))}>
                      Ver na agenda
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {form && editing && (
        <form className="card agenda-form" onSubmit={onSave} noValidate aria-label={editing.mode === 'new' ? 'Marcar consulta' : 'Mudar consulta'}>
          <h2>{editing.mode === 'new' ? 'Marcar consulta' : 'Mudar consulta'}</h2>
          <div className="agenda-fields">
            <div className="field">
              <label htmlFor="appointment-patient">Paciente</label>
              <select
                id="appointment-patient"
                value={form.patient_id}
                onChange={set('patient_id')}
                disabled={!!editingAppointment}
                aria-invalid={!!errors.patient_id}
              >
                <option value="">Escolha a paciente</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.status === 'active' ? p.name : `${p.name} (${APP_STATUS_LABEL[p.status]})`}
                  </option>
                ))}
              </select>
              {errors.patient_id && <span className="field-error">{errors.patient_id}</span>}
            </div>
            <div className="field">
              <label htmlFor="appointment-type">Tipo de consulta</label>
              <select id="appointment-type" value={form.consult_type_id} onChange={set('consult_type_id')} aria-invalid={!!errors.consult_type_id}>
                <option value="">Escolha o tipo</option>
                {types
                  .filter((t) => t.active || t.id === editingAppointment?.consult_type_id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {durationLabel(t.duration_minutes)} · {priceLabel(t.price_eur)}
                    </option>
                  ))}
              </select>
              {errors.consult_type_id && <span className="field-error">{errors.consult_type_id}</span>}
            </div>
            <div className="field">
              <label htmlFor="appointment-location">Local</label>
              <select id="appointment-location" value={form.location_id} onChange={set('location_id')} aria-invalid={!!errors.location_id}>
                <option value="">Escolha o local</option>
                {locations
                  .filter((l) => l.active || l.id === editingAppointment?.location_id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.kind === 'online' ? `Online · ${l.name}` : l.name}
                    </option>
                  ))}
              </select>
              {errors.location_id && <span className="field-error">{errors.location_id}</span>}
            </div>
            <div className="field">
              <label htmlFor="appointment-date">Data</label>
              <input id="appointment-date" type="date" value={form.date} onChange={set('date')} aria-invalid={!!errors.date} />
              {errors.date && <span className="field-error">{errors.date}</span>}
            </div>
            <div className="field">
              <label htmlFor="appointment-time">Hora</label>
              <TimeField id="appointment-time" value={form.time} onChange={(time) => setForm((f) => (f ? { ...f, time } : f))} invalid={!!errors.time} />
              {errors.time && <span className="field-error">{errors.time}</span>}
            </div>
          </div>
          <p className="muted small">O preço é só informativo. A consulta fica confirmada.</p>
          <div className="form-actions">
            <button type="submit" className="button" disabled={busy}>
              {editing.mode === 'new' ? 'Marcar' : 'Guardar a mudança'}
            </button>
            <button type="button" className="button secondary" onClick={close} disabled={busy}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {!data ? (
        <p className="notice">A carregar a agenda…</p>
      ) : (
        <div className={view === 'semana' ? 'agenda-week' : 'agenda-day'}>
          {days.map((d) => {
            const list = appointmentsOn(appointments, d)
            return (
              <section key={d} className="agenda-column" aria-label={dayLabel(d)}>
                {view === 'semana' && (
                  <h2 className={d === today ? 'agenda-today' : undefined}>
                    <button type="button" className="link" onClick={() => (setView('dia'), setDate(d))}>
                      {dayLabel(d)}
                    </button>
                  </h2>
                )}
                {list.length ? (
                  <ul className="appointments">
                    {list.map(card)}
                  </ul>
                ) : (
                  <p className="muted small">Sem consultas.</p>
                )}
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}
