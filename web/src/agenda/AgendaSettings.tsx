import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { PatientsError } from '../patients/repository'
import {
  consultTypeForm,
  durationLabel,
  locationForm,
  priceLabel,
  validateConsultType,
  validateLocation,
  type ConsultType,
  type ConsultTypeForm,
  type Location,
  type LocationForm,
} from './model'
import type { AgendaRepository, AgendaSettings as Settings } from './repository'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

type Editing = { what: 'type'; type?: ConsultType } | { what: 'location'; location?: Location }

/** Consult types (name, duration, price) and locations (in person or online), editable (INU-95). */
export function AgendaSettings({ repository }: { repository: AgendaRepository | null }) {
  const [data, setData] = useState<Settings | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [typeForm, setTypeForm] = useState<ConsultTypeForm>(() => consultTypeForm())
  const [placeForm, setPlaceForm] = useState<LocationForm>(() => locationForm())
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repository) return
    try {
      setData(await repository.settings())
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!repository) return <main className="agenda"><p className="notice">Servidor por configurar.</p></main>

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true)
    try {
      await action()
      setNotice({ text: done })
      setEditing(null)
      await reload()
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      setBusy(false)
    }
  }

  function editType(type?: ConsultType) {
    setEditing({ what: 'type', type })
    setTypeForm(consultTypeForm(type))
    setErrors({})
    setNotice(null)
  }

  function editLocation(location?: Location) {
    setEditing({ what: 'location', location })
    setPlaceForm(locationForm(location))
    setErrors({})
    setNotice(null)
  }

  function onSaveType(event: FormEvent) {
    event.preventDefault()
    if (editing?.what !== 'type' || !repository) return
    const result = validateConsultType(typeForm)
    if ('errors' in result) return setErrors(result.errors)
    void run(() => repository.saveType(result.draft, editing.type?.id), 'Tipo de consulta guardado.')
  }

  function onSaveLocation(event: FormEvent) {
    event.preventDefault()
    if (editing?.what !== 'location' || !repository) return
    const result = validateLocation(placeForm)
    if ('errors' in result) return setErrors(result.errors)
    void run(() => repository.saveLocation(result.draft, editing.location?.id), 'Local guardado.')
  }

  const cancel = (
    <button type="button" className="button secondary" onClick={() => setEditing(null)} disabled={busy}>
      Cancelar
    </button>
  )

  return (
    <main className="agenda">
      <a className="back" href="#/">
        ← Agenda
      </a>
      <h1>Tipos de consulta e locais</h1>
      {notice && (
        <p className={notice.error ? 'notice notice-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}
      {!data ? (
        <p className="notice">A carregar…</p>
      ) : (
        <div className="agenda-settings">
          <section className="card" aria-label="Tipos de consulta">
            <div className="section-head">
              <h2>Tipos de consulta</h2>
              <button type="button" className="button secondary" onClick={() => editType()} disabled={busy}>
                Novo tipo
              </button>
            </div>
            <p className="muted small">O preço é só informativo: não há pagamentos.</p>
            {data.types.length === 0 && <p className="muted small">Ainda não há tipos de consulta.</p>}
            <ul className="settings-list">
              {data.types.map((t) => (
                <li key={t.id} aria-label={t.name}>
                  <span>
                    <strong>{t.name}</strong> · {durationLabel(t.duration_minutes)} · {priceLabel(t.price_eur)}
                    {!t.active && <span className="pill pill-deactivated">Arquivado</span>}
                  </span>
                  <span className="form-actions">
                    <button type="button" className="link" onClick={() => editType(t)} disabled={busy}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => void run(() => repository.setTypeActive(t.id, !t.active), t.active ? 'Tipo arquivado.' : 'Tipo reativado.')}
                      disabled={busy}
                    >
                      {t.active ? 'Arquivar' : 'Reativar'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {editing?.what === 'type' && (
              <form className="agenda-fields" onSubmit={onSaveType} noValidate aria-label={editing.type ? 'Editar tipo de consulta' : 'Novo tipo de consulta'}>
                <div className="field">
                  <label htmlFor="type-name">Nome</label>
                  <input id="type-name" value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} aria-invalid={!!errors.name} />
                  {errors.name && <span className="field-error">{errors.name}</span>}
                </div>
                <div className="field">
                  <label htmlFor="type-duration">Duração (minutos)</label>
                  <input id="type-duration" inputMode="numeric" value={typeForm.duration} onChange={(e) => setTypeForm({ ...typeForm, duration: e.target.value })} aria-invalid={!!errors.duration} />
                  {errors.duration && <span className="field-error">{errors.duration}</span>}
                </div>
                <div className="field">
                  <label htmlFor="type-price">Preço (€, opcional)</label>
                  <input id="type-price" inputMode="decimal" value={typeForm.price} onChange={(e) => setTypeForm({ ...typeForm, price: e.target.value })} aria-invalid={!!errors.price} />
                  {errors.price && <span className="field-error">{errors.price}</span>}
                </div>
                <div className="form-actions">
                  <button type="submit" className="button" disabled={busy}>
                    Guardar o tipo
                  </button>
                  {cancel}
                </div>
              </form>
            )}
          </section>

          <section className="card" aria-label="Locais">
            <div className="section-head">
              <h2>Locais</h2>
              <button type="button" className="button secondary" onClick={() => editLocation()} disabled={busy}>
                Novo local
              </button>
            </div>
            <p className="muted small">Para consultas online, cole o link da sua sala de videochamada (por exemplo, Google Meet ou Zoom).</p>
            {data.locations.length === 0 && <p className="muted small">Ainda não há locais.</p>}
            <ul className="settings-list">
              {data.locations.map((l) => (
                <li key={l.id} aria-label={l.name}>
                  <span>
                    <strong>{l.name}</strong> · {l.kind === 'online' ? `Online · ${l.meeting_url}` : l.address}
                    {!l.active && <span className="pill pill-deactivated">Arquivado</span>}
                  </span>
                  <span className="form-actions">
                    <button type="button" className="link" onClick={() => editLocation(l)} disabled={busy}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => void run(() => repository.setLocationActive(l.id, !l.active), l.active ? 'Local arquivado.' : 'Local reativado.')}
                      disabled={busy}
                    >
                      {l.active ? 'Arquivar' : 'Reativar'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {editing?.what === 'location' && (
              <form className="agenda-fields" onSubmit={onSaveLocation} noValidate aria-label={editing.location ? 'Editar local' : 'Novo local'}>
                <fieldset className="supermarkets">
                  <legend>Tipo de local</legend>
                  <label className="check">
                    <input type="radio" name="kind" checked={placeForm.kind === 'in_person'} onChange={() => setPlaceForm({ ...placeForm, kind: 'in_person' })} />
                    Presencial
                  </label>
                  <label className="check">
                    <input type="radio" name="kind" checked={placeForm.kind === 'online'} onChange={() => setPlaceForm({ ...placeForm, kind: 'online' })} />
                    Online
                  </label>
                </fieldset>
                <div className="field">
                  <label htmlFor="location-name">Nome</label>
                  <input id="location-name" value={placeForm.name} onChange={(e) => setPlaceForm({ ...placeForm, name: e.target.value })} aria-invalid={!!errors.name} />
                  {errors.name && <span className="field-error">{errors.name}</span>}
                </div>
                {placeForm.kind === 'in_person' ? (
                  <div className="field">
                    <label htmlFor="location-address">Morada</label>
                    <input id="location-address" value={placeForm.address} onChange={(e) => setPlaceForm({ ...placeForm, address: e.target.value })} aria-invalid={!!errors.address} />
                    {errors.address && <span className="field-error">{errors.address}</span>}
                  </div>
                ) : (
                  <div className="field">
                    <label htmlFor="location-url">Link da sala de videochamada</label>
                    <input id="location-url" type="url" value={placeForm.meeting_url} onChange={(e) => setPlaceForm({ ...placeForm, meeting_url: e.target.value })} aria-invalid={!!errors.meeting_url} />
                    {errors.meeting_url && <span className="field-error">{errors.meeting_url}</span>}
                  </div>
                )}
                <div className="form-actions">
                  <button type="submit" className="button" disabled={busy}>
                    Guardar o local
                  </button>
                  {cancel}
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
