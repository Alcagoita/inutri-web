import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { lisbonToday } from '../patients/model'
import { PatientsError } from '../patients/repository'
import {
  dateIsOver,
  lisbonParts,
  liveOffer,
  locationLabel,
  longDate,
  offerRange,
  offerTimes,
  sortWaitlist,
  timeLabel,
  type OfferTime,
  type WaitlistEntry,
} from './model'
import type { AgendaRepository, WaitlistData } from './repository'

export const WAITLIST_HREF = '#/agenda/lista-de-espera'

function message(error: unknown): string {
  return error instanceof PatientsError ? error.message : 'Não foi possível concluir. Tente outra vez.'
}

/** The waiting list for an earlier consult (INU-97), shown in the order they joined (no priority), and offering a free time by hand. */
export function WaitlistPage({ repository, now }: { repository: AgendaRepository | null; now?: Date }) {
  const [data, setData] = useState<WaitlistData | null>(null)
  const [offering, setOffering] = useState<{ id: string; times: OfferTime[] | null; chosen: string } | null>(null)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repository) return
    try {
      setData(await repository.waitlist())
    } catch (e) {
      setNotice({ text: message(e), error: true })
    }
  }, [repository])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!repository) return <main className="agenda"><p className="notice">Servidor por configurar.</p></main>

  const at = now ?? new Date()
  const today = now ? lisbonParts(now).date : lisbonToday()
  const entries = sortWaitlist(data?.entries ?? [])
  const patientName = (e: WaitlistEntry) => data?.patients.find((p) => p.id === e.patient_id)?.name ?? '—'

  async function open(entry: WaitlistEntry) {
    if (!repository) return
    setNotice(null)
    setOffering({ id: entry.id, times: null, chosen: '' })
    try {
      const { from, to } = offerRange(entry, at)
      const times = offerTimes(await repository.freeSlots(entry.consult_type_id, from, to))
      setOffering((o) => (o?.id === entry.id ? { ...o, times, chosen: times[0]?.starts_at ?? '' } : o))
    } catch (e) {
      setOffering((o) => (o?.id === entry.id ? null : o))
      setNotice({ text: message(e), error: true })
    }
  }

  async function onOffer(event: FormEvent, entry: WaitlistEntry) {
    event.preventDefault()
    if (!repository || !offering?.chosen) return
    setBusy(true)
    try {
      const { emailQueued } = await repository.offerTime(entry.id, offering.chosen)
      const told = emailQueued ? 'É avisada na app e por email.' : 'É avisada na app; o email não seguiu.'
      setNotice({ text: `Vaga oferecida a ${patientName(entry)}: ${timeLabel(offering.chosen)}. ${told}` })
    } catch (e) {
      setNotice({ text: message(e), error: true })
    } finally {
      // After a refusal too: the time or the list changed meanwhile.
      setOffering(null)
      await reload()
      setBusy(false)
    }
  }

  function offerForm(entry: WaitlistEntry) {
    if (offering?.id !== entry.id) return null
    const { times, chosen } = offering
    const close = (
      <button type="button" className="link" onClick={() => setOffering(null)} disabled={busy}>
        {times?.length ? 'Cancelar' : 'Fechar'}
      </button>
    )
    if (!times) return <p className="small">A ver as horas livres…</p>
    if (!times.length)
      return (
        <div className="decline">
          <p className="small">
            Não há horas livres para este tipo de consulta antes de {longDate(entry.until_date)}. As horas livres vêm dos horários abertos.
          </p>
          <div className="form-actions">{close}</div>
        </div>
      )
    const places = times.find((t) => t.starts_at === chosen)?.location_ids ?? []
    const others = entries.filter((e) => e.id !== entry.id && liveOffer(e, at) && Date.parse(liveOffer(e, at)!) === Date.parse(chosen))
    return (
      <form className="decline" onSubmit={(e) => void onOffer(e, entry)} aria-label={`Oferecer vaga a ${patientName(entry)}`}>
        <div className="field">
          <label htmlFor={`offer-${entry.id}`}>Hora livre</label>
          <select id={`offer-${entry.id}`} value={chosen} onChange={(e) => setOffering({ ...offering, chosen: e.target.value })}>
            {times.map((t) => (
              <option key={t.starts_at} value={t.starts_at}>
                {timeLabel(t.starts_at)}
              </option>
            ))}
          </select>
        </div>
        <p className="small">{places.map((id) => locationLabel(data?.locations.find((l) => l.id === id))).join(' ou ')}</p>
        {others.length > 0 && (
          <p className="small">Esta hora também foi oferecida a {others.map(patientName).join(', ')}. Fica para quem a pedir primeiro.</p>
        )}
        <div className="form-actions">
          <button type="submit" className="button" disabled={busy}>
            Oferecer
          </button>
          {close}
        </div>
      </form>
    )
  }

  return (
    <main className="agenda">
      <a className="back" href="#/">
        ← Agenda
      </a>
      <div className="section-head">
        <div>
          <h1>Lista de espera</h1>
          <p className="muted">
            Quando uma consulta é desmarcada ou abre um horário, são avisadas ao mesmo tempo todas as pacientes a quem a hora serve; a primeira
            a pedi-la fica com ela. A ordem de entrada não dá prioridade. O pedido espera sempre pela sua aprovação.
          </p>
        </div>
      </div>

      {notice && (
        <p className={notice.error ? 'notice notice-error' : 'notice'} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      {!data ? (
        !notice?.error && <p className="notice">A carregar…</p>
      ) : entries.length === 0 ? (
        <p className="muted">Ninguém está à espera de uma consulta mais cedo.</p>
      ) : (
        <ol className="settings-list card" aria-label="Lista de espera">
          {entries.map((e, i) => {
            const offer = liveOffer(e, at)
            const over = dateIsOver(e, today)
            return (
              <li key={e.id} aria-label={`${i + 1}. ${patientName(e)}`}>
                <span>
                  <strong>
                    {i + 1}. {patientName(e)}
                  </strong>
                  {offer ? (
                    <span className="pill pill-green">Vaga oferecida</span>
                  ) : (
                    <span className="pill pill-plain">{over ? 'Data passada' : 'À espera'}</span>
                  )}
                  <br />
                  <span className="small">
                    {data.types.find((t) => t.id === e.consult_type_id)?.name ?? '—'} · antes de {longDate(e.until_date)} · na lista desde{' '}
                    {longDate(lisbonParts(e.created_at).date)}
                  </span>
                  {offer && (
                    <>
                      <br />
                      <span className="small">Oferecida: {timeLabel(offer)}</span>
                    </>
                  )}
                </span>
                {!over && offering?.id !== e.id && (
                  <span className="form-actions">
                    <button type="button" className="button secondary" onClick={() => void open(e)} disabled={busy}>
                      {offer ? 'Oferecer outra hora' : 'Oferecer vaga'}
                    </button>
                  </span>
                )}
                {offerForm(e)}
              </li>
            )
          })}
        </ol>
      )}
    </main>
  )
}
