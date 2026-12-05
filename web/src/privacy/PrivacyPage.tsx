import { PRIVACY_HREF, PRIVACY_POLICY } from './policy'

/** Back to where she came from (the consent page or the website); the start page when opened directly. */
function back() {
  if (window.history.length > 1) window.history.back()
  else window.location.hash = '#/'
}

/**
 * The privacy policy (INU-22). Open without login, like the consent page: a patient reaches it from the consent page
 * and the professional from the footer. Sober voice; no health data.
 */
export function PrivacyPage() {
  return (
    <main className="consent-page">
      <p className="consent-brand">{__APP_NAME__}</p>
      <article className="card">
        <h1>{PRIVACY_POLICY.title}</h1>
        {PRIVACY_POLICY.provisional && <p className="consent-provisional">Texto provisório</p>}
        {PRIVACY_POLICY.sections.map((s) => (
          <section key={s.title} className="policy-section">
            <h2>{s.title}</h2>
            <p>{s.text}</p>
          </section>
        ))}
        <p className="muted small">Versão do texto: {PRIVACY_POLICY.version}</p>
      </article>
      <button type="button" className="link policy-back" onClick={back}>
        Voltar
      </button>
    </main>
  )
}

/** The footer with the privacy policy link: on every page after login and on the consent page. */
export function PrivacyFooter() {
  return (
    <footer className="site-footer">
      <a href={PRIVACY_HREF}>Política de privacidade</a>
    </footer>
  )
}
