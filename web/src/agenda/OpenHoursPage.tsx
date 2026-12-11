import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { lisbonToday } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  durationLabel,
  locationLabel,
  periodDays,
  periodForm,
  periodIsOver,
  sortPeriods,
  validatePeriod,
  WEEKDAYS,
  type Period,
  type PeriodForm,
} from './model'
import type { AgendaRepository, AgendaSettings } from './repository'

export const HOURS_HREF = '#/agenda/horarios'
const SETTINGS_HREF = '#/agenda/definicoes'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** The periods she opens for requests from the app (INU-96): one day or every week, hours, location, types. */
export function OpenHoursPage({ repository, today = lisbonToday() }: { repository: AgendaRepository | null; today?: string }) {
  const [settings, setSettings] = useState<AgendaSettings | null>(null)
  const [periods, setPeriods] = useState<Period[] | null>(null)
  const [form, setForm] = useState<PeriodForm | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof PeriodForm, string>>>({})
  const [closing, setClosing] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repository) return
    try {
      const [s, p] = await Promise.all([repository.settings(), repository.periods()])
      setSettings(s)
      setPeriods(p)
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!repository) return <main className="agenda"><p className="notice">Servidor por configurar.</p></main>

  const types = settings?.types ?? []
  const locations = settings?.locations ?? []
  const ready = types.some((t) => t.active) && locations.some((l) => l.active)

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

  function open() {
    setForm(periodForm(today, types, locations))
    setErrors({})
    setNotice(null)
    setClosing(null)
  }

  async function onSave(event: FormEvent) {
    event.preventDefault()
    if (!form || !repository) return
    const result = validatePeriod(form, { types, locations, today })
    if ('errors' in result) return setErrors(result.errors)
    setErrors({})
    if (await run(() => repository.savePeriod(result.draft), 'Horário aberto. As pacientes com a app já podem pedir estas horas.'))
      setForm(null)
  }

  async function onClose(id: string) {
    if (!repository) return
    if (await run(() => repository.removePeriod(id), 'Horário fechado. As consultas já marcadas ficam.')) setClosing(null)
  }

  const set = (field: keyof PeriodForm) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, [field]: e.target.value } : f))

  function toggleType(id: string) {
    setForm((f) =>
      f ? { ...f, consult_type_ids: f.consult_type_ids.includes(id) ? f.consult_type_ids.filter((t) => t !== id) : [...f.consult_type_ids, id] } : f,
    )
  }

  return (
    <main className="agenda">
      <a className="back" href="#/">
        ← Agenda
      </a>
      <div className="section-head">
        <div>
          <h1>Horários abertos</h1>
          <p className="muted">As pacientes com a app pedem uma marcação nestas horas. Cada pedido espera pela sua aprovação.</p>
        </div>
        <button type="button" className="button" onClick={open} disabled={!settings || !ready || busy}>
          Abrir horário
        </button>
      </div>

      {notice && (
        <p className={notice.error ? 'notice notice-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      {settings && !ready && (
        <p className="notice">
          Para abrir horários, crie primeiro um tipo de consulta e um local em{' '}
          <a href={SETTINGS_HREF}>Tipos de consulta e locais</a>.
        </p>
      )}

      {form && (
        <form className="card agenda-form" onSubmit={onSave} noValidate aria-label="Abrir horário">
          <h2>Abrir horário</h2>
          <fieldset className="supermarkets">
            <legend>Quando</legend>
            <label className="check">
              <input type="radio" name="repeat" checked={form.repeat === 'weekly'} onChange={() => setForm({ ...form, repeat: 'weekly' })} />
              Todas as semanas
            </label>
            <label className="check">
              <input type="radio" name="repeat" checked={form.repeat === 'once'} onChange={() => setForm({ ...form, repeat: 'once' })} />
              Um dia
            </label>
          </fieldset>
          <div className="agenda-fields">
            {form.repeat === 'once' ? (
              <div className="field">
                <label htmlFor="period-date">Dia</label>
                <input id="period-date" type="date" min={today} value={form.date} onChange={set('date')} aria-invalid={!!errors.date} />
                {errors.date && <span className="field-error">{errors.date}</span>}
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="period-weekday">Dia da semana</label>
                  <select id="period-weekday" value={form.weekday} onChange={set('weekday')} aria-invalid={!!errors.weekday}>
                    {WEEKDAYS.map((d, i) => (
                      <option key={d} value={String(i)}>
                        {d}
                      </option>
                    ))}
                  </select>
                  {errors.weekday && <span className="field-error">{errors.weekday}</span>}
                </div>
                <div className="field">
                  <label htmlFor="period-from">A partir de</label>
                  <input id="period-from" type="date" value={form.valid_from} onChange={set('valid_from')} aria-invalid={!!errors.valid_from} />
                  {errors.valid_from && <span className="field-error">{errors.valid_from}</span>}
                </div>
                <div className="field">
                  <label htmlFor="period-until">Até (opcional)</label>
                  <input id="period-until" type="date" value={form.valid_until} onChange={set('valid_until')} aria-invalid={!!errors.valid_until} />
                  {errors.valid_until && <span className="field-error">{errors.valid_until}</span>}
                </div>
              </>
            )}
            <div className="field">
              <label htmlFor="period-starts">Das</label>
              <input id="period-starts" type="time" step={300} value={form.starts} onChange={set('starts')} aria-invalid={!!errors.starts} />
              {errors.starts && <span className="field-error">{errors.starts}</span>}
            </div>
            <div className="field">
              <label htmlFor="period-ends">Às</label>
              <input id="period-ends" type="time" step={300} value={form.ends} onChange={set('ends')} aria-invalid={!!errors.ends} />
              {errors.ends && <span className="field-error">{errors.ends}</span>}
            </div>
            <div className="field">
              <label htmlFor="period-location">Local</label>
              <select id="period-location" value={form.location_id} onChange={set('location_id')} aria-invalid={!!errors.location_id}>
                <option value="">Escolha o local</option>
                {locations
                  .filter((l) => l.active)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.kind === 'online' ? `Online · ${l.name}` : l.name}
                    </option>
                  ))}
              </select>
              {errors.location_id && <span className="field-error">{errors.location_id}</span>}
            </div>
          </div>
          <fieldset className="supermarkets">
            <legend>Tipos de consulta aceites</legend>
            {types
              .filter((t) => t.active)
              .map((t) => (
                <label key={t.id} className="check">
                  <input type="checkbox" checked={form.consult_type_ids.includes(t.id)} onChange={() => toggleType(t.id)} />
                  {t.name} · {durationLabel(t.duration_minutes)}
                </label>
              ))}
            {errors.consult_type_ids && <span className="field-error">{errors.consult_type_ids}</span>}
          </fieldset>
          <p className="muted small">As horas livres seguem a duração de cada tipo, a partir da hora de início.</p>
          <div className="form-actions">
            <button type="submit" className="button" disabled={busy}>
              Abrir
            </button>
            <button type="button" className="button secondary" onClick={() => setForm(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {!periods ? (
        <p className="notice">A carregar…</p>
      ) : periods.length === 0 ? (
        <p className="muted">Ainda não há horários abertos. Sem horários, as pacientes não conseguem pedir marcações na app.</p>
      ) : (
        <ul className="settings-list card" aria-label="Horários">
          {sortPeriods(periods, today).map((p) => {
            const location = locations.find((l) => l.id === p.location_id)
            const accepted = types.filter((t) => p.consult_type_ids.includes(t.id)).map((t) => t.name)
            return (
              <li key={p.id} aria-label={`${periodDays(p)}, ${p.starts_at}–${p.ends_at}`}>
                <span>
                  <strong>{periodDays(p)}</strong> · {p.starts_at}–{p.ends_at}
                  {periodIsOver(p, today) && <span className="pill pill-deactivated">Terminado</span>}
                  <br />
                  <span className="small">
                    {locationLabel(location)} · {accepted.length ? accepted.join(', ') : 'Sem tipos de consulta'}
                  </span>
                </span>
                <span className="form-actions">
                  {closing === p.id ? (
                    <span className="confirm">
                      Fechar este horário? As consultas já marcadas ficam.{' '}
                      <button type="button" className="link" onClick={() => void onClose(p.id)} disabled={busy}>
                        Sim, fechar
                      </button>
                      <button type="button" className="link" onClick={() => setClosing(null)} disabled={busy}>
                        Não
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="link" onClick={() => setClosing(p.id)} disabled={busy}>
                      Fechar
                    </button>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
