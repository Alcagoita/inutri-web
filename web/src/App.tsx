import { useEffect, useState, type FormEvent } from 'react'
import { checkServer, readServerConfig, type ServerStatus } from './server'

const STATUS_TEXT: Record<ServerStatus, string> = {
  'not-configured': 'Servidor por configurar',
  checking: 'A verificar o servidor…',
  connected: 'Ligado ao servidor',
  unreachable: 'Sem ligação ao servidor',
}

function Logo({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <path d="M3 10 A11 11 0 0 0 25 10 Z" fill="#DDEFC8" />
      <path d="M3 10 A11 11 0 0 0 25 10" fill="none" stroke="#A8D13C" strokeWidth="2.5" />
      <circle cx="10" cy="14" r="1.3" fill="#2E2A26" />
      <circle cx="14" cy="17" r="1.3" fill="#2E2A26" />
      <circle cx="18" cy="14" r="1.3" fill="#2E2A26" />
    </svg>
  )
}

export function App({ check = checkServer }: { check?: typeof checkServer }) {
  const [status, setStatus] = useState<ServerStatus>('checking')
  const [notice, setNotice] = useState(false)

  useEffect(() => {
    let alive = true
    check(readServerConfig(import.meta.env)).then((s) => alive && setStatus(s))
    return () => {
      alive = false
    }
  }, [check])

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    setNotice(true)
  }

  return (
    <div className="page">
      <section className="brand">
        <div className="brand-name">
          <Logo size={36} />
          {__APP_NAME__}
        </div>
        <div className="brand-text">
          <p className="brand-title">Acompanhamento nutricional, feito à mão para cada paciente.</p>
          <p className="brand-sub">Área reservada à nutricionista. Os dados de saúde ficam guardados na Europa.</p>
        </div>
      </section>

      <main className="side">
        <form className="login" onSubmit={onSubmit} noValidate>
          <h1>Entrar</h1>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="username" />
          </div>
          <div className="field">
            <div className="field-row">
              <label htmlFor="password">Palavra-passe</label>
              <a href="#" onClick={(e) => e.preventDefault()}>
                Esqueci-me da palavra-passe
              </a>
            </div>
            <input id="password" name="password" type="password" autoComplete="current-password" />
          </div>
          <button type="submit">Entrar</button>
          {notice && (
            <p className="notice" role="status">
              O login ainda não está ativo nesta versão de teste.
            </p>
          )}
          <div className="info">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1F5135" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            <p>
              A seguir pedimos o segundo passo: a sua <strong>passkey</strong> (impressão digital, Touch ID ou Windows
              Hello) ou, em alternativa, um <strong>código enviado por email</strong>. É obrigatório, porque aqui há
              dados de saúde. A sessão fica aberta 7 dias neste computador.
            </p>
          </div>
          <p className={`server server-${status}`} data-testid="server-status">
            <span className="dot" aria-hidden="true" />
            {STATUS_TEXT[status]}
          </p>
        </form>
      </main>
    </div>
  )
}
