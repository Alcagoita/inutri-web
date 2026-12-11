import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { APP_STATUS_LABEL, lisbonToday } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  appointmentForm,
  appointmentsOn,
  consultsHref,
  dayLabel,
  durationLabel,
  lisbonParts,
  locationLabel,
  minutesBetween,
  priceLabel,
  stepDate,
  validateAppointment,
  viewDays,
  viewRange,
  viewTitle,
  type AgendaView,
  type Appointment,
  type AppointmentForm,
} from './model'
import type { AgendaData, AgendaRepository } from './repository'
import { TimeField } from '../time/TimeField'

export const SETTINGS_HREF = '#/agenda/definicoes'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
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

  const set = (field: keyof AppointmentForm) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, [field]: e.target.value } : f))

  const editingAppointment = editing?.mode === 'edit' ? editing.appointment : undefined

  function card(a: Appointment) {
    const patient = patients.find((p) => p.id === a.patient_id)
    const type = types.find((t) => t.id === a.consult_type_id)
    const location = locations.find((l) => l.id === a.location_id)
    const start = lisbonParts(a.starts_at).time
    const end = lisbonParts(a.ends_at).time
    return (
      <li key={a.id} className="appointment" aria-label={`${start} ${patient?.name ?? 'Pedido sem paciente'}`}>
        <p className="appointment-time">
          {start}–{end}
          {a.status === 'requested' && <span className="pill pill-invited">Pedido</span>}
        </p>
        <p className="appointment-who">
          {patient ? patient.name : 'Pedido sem paciente'}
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
        <div className="form-actions">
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
