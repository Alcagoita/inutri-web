import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { dayLabel, durationLabel, lisbonParts, priceLabel } from '../agenda/model'
import { PRIVACY_HREF, PRIVACY_POLICY } from '../privacy/policy'
import {
  CONFIRM_HOURS,
  EMAIL_MAX,
  NAME_MAX,
  NOTE_MAX,
  validateContact,
  type BookingContact,
  type ContactErrors,
} from '../../../supabase/functions/_shared/booking'
import {
  LAST_WINDOW,
  placeLabel,
  slotLocations,
  slotsByDay,
  windowRange,
  type PublicConsultType,
  type PublicSlot,
} from './model'
import { BookingError, type BookingRepository } from './repository'

const EMPTY: BookingContact = { name: '', email: '', phone: '', note: '' }

function message(error: unknown): string {
  return error instanceof BookingError ? error.message : 'Não foi possível concluir. Tenta outra vez daqui a pouco.'
}

/**
 * The public booking page (INU-98): no login, free times by consult type and place, and a request that reaches the
 * agenda only after the email is confirmed. It never shows a name, a contact or the video-room link.
 */
export function BookingPage({ slug, repository, now = () => new Date() }: { slug: string; repository: BookingRepository | null; now?: () => Date }) {
  const [types, setTypes] = useState<PublicConsultType[] | null>(null)
  const [typeId, setTypeId] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [slots, setSlots] = useState<PublicSlot[] | null>(null)
  const [place, setPlace] = useState<string | null>(null)
  const [slot, setSlot] = useState<PublicSlot | null>(null)
  const [form, setForm] = useState<BookingContact>(EMPTY)
  const [accepted, setAccepted] = useState(false)
  const [errors, setErrors] = useState<ContactErrors & { privacy?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  // Bumped to read the free times again, after one was taken.
  const [round, setRound] = useState(0)
  // The clock is read when a window opens, not on every render.
  const [clock] = useState(() => now)

  useEffect(() => {
    if (!repository) return
    let live = true
    repository
      .types(slug)
      .then((list) => {
        if (!live) return
        setTypes(list)
        if (list.length === 1) setTypeId(list[0].id)
      })
      .catch((e) => live && setError(message(e)))
    return () => {
      live = false
    }
  }, [repository, slug])

  useEffect(() => {
    if (!repository || !typeId) return
    let live = true
    const { from, to } = windowRange(page, clock())
    setSlots(null)
    repository
      .slots(slug, typeId, from, to)
      .then((list) => live && setSlots(list))
      .catch((e) => live && setError(message(e)))
    return () => {
      live = false
    }
  }, [repository, slug, typeId, page, round, clock])

  const chooseType = useCallback((id: string) => {
    setTypeId(id)
    setPage(0)
    setPlace(null)
    setSlot(null)
    setError(null)
  }, [])

  const type = types?.find((t) => t.id === typeId)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!repository || !slot || !typeId) return
    const result = validateContact(form)
    const privacy = accepted ? undefined : 'Para pedires a consulta, aceita a política de privacidade.'
    if ('errors' in result || privacy) {
      setErrors({ ...('errors' in result ? result.errors : {}), ...(privacy ? { privacy } : {}) })
      return
    }
    setErrors({})
    setError(null)
    setBusy(true)
    try {
      await repository.request({
        ...result.contact,
        slug,
        consultTypeId: typeId,
        locationId: slot.location_id,
        startsAt: slot.starts_at,
        privacyVersion: PRIVACY_POLICY.version,
      })
      setSentTo(result.contact.email)
    } catch (e) {
      setError(message(e))
      if (e instanceof BookingError && e.code === 'taken') {
        setSlot(null)
        setRound((r) => r + 1)
      }
    } finally {
      setBusy(false)
    }
  }

  const field = (name: keyof BookingContact) => ({
    id: `booking-${name}`,
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: e.target.value })),
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `booking-${name}-error` : undefined,
  })
  const fieldError = (name: keyof BookingContact) =>
    errors[name] && (
      <span className="field-error" id={`booking-${name}-error`}>
        {errors[name]}
      </span>
    )

  const when = slot && `${dayLabel(lisbonParts(slot.starts_at).date)}, às ${lisbonParts(slot.starts_at).time}`
  const places = slotLocations(slots ?? [])
  // A place chosen in another window may have no times in this one.
  const chosenPlace = places.some((p) => p.id === place) ? place : null
  const days = slotsByDay((slots ?? []).filter((s) => !chosenPlace || s.location_id === chosenPlace))

  if (!repository)
    return (
      <main className="consent-page">
        <p className="consent-brand">{__APP_NAME__}</p>
        <p className="foods-notice error">Esta página ainda não está disponível.</p>
      </main>
    )

  if (sentTo)
    return (
      <main className="consent-page">
        <p className="consent-brand">{__APP_NAME__}</p>
        <article className="card" role="status">
          <h1>Falta só confirmares o email</h1>
          <p>
            Enviámos um link para <strong>{sentTo}</strong>. Abre-o nas próximas {CONFIRM_HOURS} horas para o teu pedido
            para {when} chegar à nutricionista.
          </p>
          <p>A hora só fica guardada quando confirmares. Se não vires o email, espreita a pasta de spam.</p>
        </article>
      </main>
    )

  return (
    <main className="consent-page booking">
      <p className="consent-brand">{__APP_NAME__}</p>
      <h1>Marcar uma consulta</h1>
      <p>Escolhe a hora que te dá mais jeito. A nutricionista confirma o pedido e recebes a resposta por email.</p>
      {error && (
        <p className="foods-notice error" role="alert">
          {error}
        </p>
      )}
      {!types ? (
        !error && <p className="muted">A abrir as marcações…</p>
      ) : types.length === 0 ? (
        <p className="foods-notice">De momento não há consultas para marcar aqui. Volta a espreitar em breve.</p>
      ) : (
        <>
          <section className="card" aria-labelledby="booking-types">
            <h2 id="booking-types">1. Que consulta procuras?</h2>
            <div className="booking-types">
              {types.map((t) => (
                <button key={t.id} type="button" className="booking-type" aria-pressed={t.id === typeId} onClick={() => chooseType(t.id)} disabled={busy}>
                  <strong>{t.name}</strong>
                  <span className="small">
                    {durationLabel(t.duration_minutes)}
                    {t.price_eur !== null && ` · ${priceLabel(t.price_eur)}`}
                  </span>
                </button>
              ))}
            </div>
            <p className="muted small">O preço é só informativo: não se paga nada aqui.</p>
          </section>

          {type && !slot && (
            <section className="card" aria-labelledby="booking-times">
              <h2 id="booking-times">2. Escolhe a hora</h2>
              {places.length > 1 && (
                <div className="chips" role="group" aria-label="Local">
                  <button type="button" className="chip" aria-pressed={!chosenPlace} onClick={() => setPlace(null)}>
                    Todos os locais
                  </button>
                  {places.map((p) => (
                    <button key={p.id} type="button" className="chip" aria-pressed={p.id === chosenPlace} onClick={() => setPlace(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
              {!slots ? (
                !error && <p className="muted">A ver as horas livres…</p>
              ) : days.length === 0 ? (
                <p>Não há horas livres nestas duas semanas.{page < LAST_WINDOW && ' Vê as semanas seguintes.'}</p>
              ) : (
                days.map((d) => (
                  <section key={d.date} aria-label={dayLabel(d.date)}>
                    <h3>{dayLabel(d.date)}</h3>
                    <div className="booking-times">
                      {d.slots.map((s) => (
                        <button key={`${s.starts_at}|${s.location_id}`} type="button" className="chip" onClick={() => (setSlot(s), setError(null))}>
                          {lisbonParts(s.starts_at).time} · {placeLabel(s)}
                        </button>
                      ))}
                    </div>
                  </section>
                ))
              )}
              <div className="form-actions">
                {page > 0 && (
                  <button type="button" className="button secondary" onClick={() => setPage(page - 1)}>
                    Semanas anteriores
                  </button>
                )}
                {page < LAST_WINDOW && (
                  <button type="button" className="button secondary" onClick={() => setPage(page + 1)}>
                    Semanas seguintes
                  </button>
                )}
              </div>
            </section>
          )}

          {type && slot && (
            <form className="card" onSubmit={onSubmit} noValidate aria-labelledby="booking-contact">
              <h2 id="booking-contact">3. Os teus contactos</h2>
              <p>
                <strong>{type.name}</strong>, {when} · {placeLabel(slot)}{' '}
                <button type="button" className="link" onClick={() => setSlot(null)} disabled={busy}>
                  Mudar a hora
                </button>
              </p>
              <div className="field">
                <label htmlFor="booking-name">Nome</label>
                <input {...field('name')} autoComplete="name" maxLength={NAME_MAX} />
                {fieldError('name')}
              </div>
              <div className="field">
                <label htmlFor="booking-email">Email</label>
                <input {...field('email')} type="email" autoComplete="email" maxLength={EMAIL_MAX} />
                {fieldError('email')}
              </div>
              <div className="field">
                <label htmlFor="booking-phone">Telefone</label>
                <input {...field('phone')} type="tel" autoComplete="tel" maxLength={30} />
                {fieldError('phone')}
              </div>
              <div className="field">
                <label htmlFor="booking-note">Nota (opcional)</label>
                <textarea {...field('note')} rows={3} maxLength={NOTE_MAX} />
                <span className="muted small">Não escrevas aqui dados de saúde: falamos disso na consulta.</span>
                {fieldError('note')}
              </div>
              <div className="field">
                <span className="check">
                  <input id="booking-privacy" type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} aria-invalid={!!errors.privacy} />
                  <label htmlFor="booking-privacy">Li e aceito a política de privacidade</label>
                </span>
                {/* In a new tab, so what she typed stays here. */}
                <a className="small" href={PRIVACY_HREF} target="_blank" rel="noopener noreferrer">
                  Ler a política de privacidade
                </a>
                {errors.privacy && <span className="field-error">{errors.privacy}</span>}
              </div>
              <button type="submit" className="button" disabled={busy}>
                Pedir esta hora
              </button>
            </form>
          )}
        </>
      )}
    </main>
  )
}
