import { useEffect, useState } from 'react'
import { PatientsError } from '../patients/repository'
import type { LinkState } from '../../../supabase/functions/_shared/consent'
import { CONSENT_TEXT, LINK_MESSAGE } from './model'
import type { ConsentLinkRepository } from './repository'

/**
 * The only website page for patients (INU-56, INU-59): no login, opened from the consent email's link.
 * It shows the consent text and "Aceito". It never shows a name or any health data.
 */
export function ConsentPage({ token, repository }: { token: string; repository: ConsentLinkRepository | null }) {
  const [state, setState] = useState<LinkState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!repository) return
    let live = true
    repository
      .check(token)
      .then((s) => live && setState(s))
      .catch((e) => live && setError(e instanceof PatientsError ? e.message : 'Não foi possível abrir o pedido. Tente outra vez.'))
    return () => {
      live = false
    }
  }, [repository, token])

  async function accept() {
    if (!repository) return
    setBusy(true)
    setError(null)
    try {
      setState(await repository.accept(token))
    } catch (e) {
      setError(e instanceof PatientsError ? e.message : 'Não foi possível guardar. Tente outra vez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="consent-page">
      <p className="consent-brand">{__APP_NAME__}</p>
      {!repository ? (
        <p className="foods-notice error">Esta página ainda não está disponível.</p>
      ) : state === 'ready' ? (
        <article className="card">
          <h1>{CONSENT_TEXT.title}</h1>
          {CONSENT_TEXT.provisional && <p className="consent-provisional">Texto provisório</p>}
          {CONSENT_TEXT.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <p className="muted small">Versão do texto: {CONSENT_TEXT.version}</p>
          <button type="button" className="button" onClick={() => void accept()} disabled={busy}>
            Aceito
          </button>
          {error && (
            <p className="foods-notice error" role="alert">
              {error}
            </p>
          )}
        </article>
      ) : state ? (
        <article className="card" role="status">
          <h1>{LINK_MESSAGE[state].title}</h1>
          <p>{LINK_MESSAGE[state].text}</p>
        </article>
      ) : error ? (
        <p className="foods-notice error" role="alert">
          {error}
        </p>
      ) : (
        <p className="muted">A abrir o pedido…</p>
      )}
    </main>
  )
}
