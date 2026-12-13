import { useState } from 'react'
import type { ConfirmState } from '../../../supabase/functions/_shared/booking'
import { CONFIRM_MESSAGE } from './model'
import { BookingError, type BookingRepository } from './repository'

/**
 * Opened from the confirmation email (INU-98). The request goes to the agenda only on the click, so a mail program
 * that opens links by itself confirms nothing.
 */
export function BookingConfirmPage({ slug, token, repository }: { slug: string; token: string; repository: BookingRepository | null }) {
  const [state, setState] = useState<ConfirmState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function confirm() {
    if (!repository) return
    setBusy(true)
    setError(null)
    try {
      setState(await repository.confirm(token))
    } catch (e) {
      // A cut or mistyped link is refused as a bad request: for her it is a link that does not work.
      if (e instanceof BookingError && e.code === 'bad_request') setState('invalid')
      else setError(e instanceof BookingError ? e.message : 'Não foi possível concluir. Tenta outra vez daqui a pouco.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="consent-page">
      <p className="consent-brand">{__APP_NAME__}</p>
      {!repository ? (
        <p className="foods-notice error">Esta página ainda não está disponível.</p>
      ) : state ? (
        <article className="card" role="status">
          <h1>{CONFIRM_MESSAGE[state].title}</h1>
          <p>{CONFIRM_MESSAGE[state].text}</p>
          {(state === 'taken' || state === 'invalid') && <a href={`#/marcar/${slug}`}>Ver as horas livres</a>}
        </article>
      ) : (
        <article className="card">
          <h1>Confirma o teu pedido</h1>
          <p>Carrega no botão para o teu pedido de consulta chegar à nutricionista.</p>
          <button type="button" className="button" onClick={() => void confirm()} disabled={busy}>
            Confirmar o meu pedido
          </button>
          {error && (
            <p className="foods-notice error" role="alert">
              {error}
            </p>
          )}
        </article>
      )}
    </main>
  )
}
