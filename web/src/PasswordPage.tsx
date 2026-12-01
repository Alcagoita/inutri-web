import { useState, type FormEvent } from 'react'
import { passwordProblem, readPasswordLink, requestRecovery, setPassword, type PasswordLink } from './password'
import type { SupabaseClient } from '@supabase/supabase-js'

type Client = Pick<SupabaseClient, 'auth'>

/** The only page the patient sees on the web: set or recover the password, then open the app. */
export function PasswordPage({ client, search, origin }: { client: Client | null; search: string; origin: string }) {
  const link = readPasswordLink(search)
  return (
    <main className="side password-page">
      {link ? <SetPasswordForm client={client} link={link} /> : <RecoveryForm client={client} origin={origin} />}
    </main>
  )
}

function SetPasswordForm({ client, link }: { client: Client | null; link: PasswordLink }) {
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const password = String(data.get('password') ?? '')
    const problem = passwordProblem(password, String(data.get('confirmation') ?? ''))
    if (problem) return setMessage(problem)
    if (!client) return setMessage('Servidor por configurar.')
    setBusy(true)
    const result = await setPassword(client, link, password)
    setBusy(false)
    if (result === 'done') return setDone(true)
    setMessage(
      result === 'link-invalid'
        ? 'Este link já não é válido. Pede um novo à tua nutricionista ou usa "Esqueci-me da palavra-passe".'
        : 'Não foi possível guardar a palavra-passe. Tenta outra vez.',
    )
  }

  if (done) {
    return (
      <div className="login">
        <h1>Palavra-passe guardada</h1>
        <p role="status">Já podes abrir a app e entrar com o teu email e a palavra-passe.</p>
      </div>
    )
  }

  return (
    <form className="login" onSubmit={onSubmit} noValidate>
      <h1>{link.type === 'invite' ? 'Escolhe a tua palavra-passe' : 'Escolhe uma nova palavra-passe'}</h1>
      <div className="field">
        <label htmlFor="password">Palavra-passe</label>
        <input id="password" name="password" type="password" autoComplete="new-password" />
      </div>
      <div className="field">
        <label htmlFor="confirmation">Repete a palavra-passe</label>
        <input id="confirmation" name="confirmation" type="password" autoComplete="new-password" />
      </div>
      <button type="submit" disabled={busy}>Guardar palavra-passe</button>
      {message && <p className="notice" role="alert">{message}</p>}
    </form>
  )
}

function RecoveryForm({ client, origin }: { client: Client | null; origin: string }) {
  const [sent, setSent] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email') ?? '')
    if (client && email.trim()) await requestRecovery(client, email, origin).catch(() => undefined)
    setSent(true)
  }

  return (
    <form className="login" onSubmit={onSubmit} noValidate>
      <h1>Recuperar a palavra-passe</h1>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" />
      </div>
      <button type="submit">Enviar email</button>
      {sent && (
        <p className="notice" role="status">
          Se este email tiver uma conta, enviámos um link para escolheres uma nova palavra-passe.
        </p>
      )}
    </form>
  )
}
