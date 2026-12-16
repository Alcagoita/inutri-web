import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { checkServer, readServerConfig, type ServerStatus } from './server'
import {
  AuthFailure,
  authMessage,
  authenticatorName,
  cleanCode,
  isSixDigits,
  newPasswordProblem,
  nextStep,
  sessionEndsAt,
  verifyWithAny,
  type AuthApi,
  type AuthState,
  type Enrollment,
  type Step,
} from './auth/auth'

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

function ShieldNote({ children }: { children: ReactNode }) {
  return (
    <div className="info">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1F5135" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
      <p>{children}</p>
    </div>
  )
}

/** The 6-digit code field, used by the second step and by the registration of an authenticator. */
function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label htmlFor="code">Código da app autenticadora</label>
      <input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

type View = 'login' | 'forgot' | 'recovery'

interface Props {
  /** The login server; null when the website has no Supabase address yet. */
  api: AuthApi | null
  check?: typeof checkServer
  now?: () => number
  /** What the professional sees once both steps are done. */
  children?: (session: { name: string | null; endsAt: Date; signOut: () => void }) => ReactNode
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

export function App({ api, check = checkServer, now = nowSeconds, children = (s) => <Home {...s} /> }: Props) {
  const [status, setStatus] = useState<ServerStatus>('checking')
  const [step, setStep] = useState<Step | 'loading'>(api ? 'loading' : 'signed-out')
  const [state, setState] = useState<AuthState | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [view, setView] = useState<View>('login')
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeated, setRepeated] = useState('')
  const [code, setCode] = useState('')
  // A new password from the recovery email waits here until the second step is done.
  const pendingPassword = useRef<string | null>(null)

  useEffect(() => {
    let alive = true
    check(readServerConfig(import.meta.env)).then((s) => alive && setStatus(s))
    return () => {
      alive = false
    }
  }, [check])

  const refresh = useCallback(async () => {
    if (!api) return
    try {
      const current = await api.state()
      const professional = current.signedIn ? await api.isProfessional() : false
      const next = nextStep(current, professional, now())
      if (next === 'not-professional' || next === 'expired') {
        await api.signOut()
        setNotice(
          next === 'expired'
            ? 'A sessão terminou ao fim de 7 dias. Entre de novo.'
            : 'Esta conta não tem acesso ao website: é só para a nutricionista.',
        )
        setState(null)
        setStep('signed-out')
        setView('login')
        return
      }
      if ((next === 'enroll-reserve' || next === 'ready') && pendingPassword.current) {
        const newPassword = pendingPassword.current
        pendingPassword.current = null
        await api.setPassword(newPassword)
        setNotice('Palavra-passe alterada.')
      }
      if (next === 'ready') setName(await api.professionalName())
      setState(current)
      setStep(next)
    } catch (e) {
      setError(authMessage(e))
      setStep((s) => (s === 'loading' ? 'signed-out' : s))
    }
  }, [api, now])

  useEffect(() => {
    if (!api) return
    void refresh()
    const stop = api.onChange(() => void refresh())
    // Coming back to the tab after days away: check the 7 days again.
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [api, refresh])

  // Each registration screen starts with a fresh QR code.
  // Only a new step or a new authenticator makes a new one, not every refresh of the session.
  const enrolling = step === 'enroll-first' || step === 'enroll-reserve'
  const factors = state?.factors ?? []
  const nextName = enrolling ? authenticatorName(factors) : null
  useEffect(() => {
    if (!api || !nextName) return
    let alive = true
    setEnrollment(null)
    api
      .enroll(nextName)
      .then((e) => alive && setEnrollment(e))
      .catch((e) => alive && setError(authMessage(e)))
    return () => {
      alive = false
    }
  }, [api, nextName])

  async function run(action: (api: AuthApi) => Promise<void>) {
    setError(null)
    if (!api) {
      setError(authMessage(new AuthFailure('not_configured')))
      return
    }
    setBusy(true)
    try {
      await action(api)
    } catch (e) {
      setError(authMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function signOut() {
    void run(async (a) => {
      await a.signOut()
      pendingPassword.current = null
      setNotice(null)
      setCode('')
      setPassword('')
      setView('login')
      await refresh()
    })
  }

  function onLogin(event: FormEvent) {
    event.preventDefault()
    setNotice(null)
    if (!email.trim() || !password) {
      setError('Escreva o email e a palavra-passe.')
      return
    }
    void run(async (a) => {
      await a.signIn(email.trim(), password)
      setPassword('')
      await refresh()
    })
  }

  function onForgot(event: FormEvent) {
    event.preventDefault()
    setNotice(null)
    if (!email.trim()) {
      setError('Escreva o email da sua conta.')
      return
    }
    void run(async (a) => {
      await a.sendRecovery(email.trim())
      setNotice('Se este email tiver conta, enviámos um código. Veja também a pasta de spam.')
      setView('recovery')
    })
  }

  function onRecovery(event: FormEvent) {
    event.preventDefault()
    setNotice(null)
    const typed = cleanCode(code)
    if (!isSixDigits(typed)) {
      setError('Escreva os 6 algarismos do código do email.')
      return
    }
    const problem = newPasswordProblem(password, repeated)
    if (problem) {
      setError(problem)
      return
    }
    void run(async (a) => {
      await a.verifyRecovery(email.trim(), typed)
      const current = await a.state()
      if (!(await a.isProfessional())) {
        // Not the website's account: refresh signs it out and says so.
        await refresh()
        return
      }
      if (current.factors.length === 0) {
        // No authenticator yet: the password can change now.
        await a.setPassword(password)
        setNotice('Palavra-passe alterada.')
      } else {
        // With an authenticator, the server asks for the second step before the change.
        pendingPassword.current = password
      }
      setCode('')
      setPassword('')
      setRepeated('')
      await refresh()
    })
  }

  function onCode(event: FormEvent) {
    event.preventDefault()
    const typed = cleanCode(code)
    if (!isSixDigits(typed)) {
      setError('Escreva os 6 algarismos que a app mostra.')
      return
    }
    void run(async (a) => {
      if (enrolling) {
        if (!enrollment) return
        await a.verify(enrollment.factorId, typed)
      } else {
        await verifyWithAny(a, factors, typed)
      }
      setCode('')
      await refresh()
    })
  }

  if (step === 'ready' && state?.secondStepAt) {
    return <>{children({ name, endsAt: sessionEndsAt(state.secondStepAt), signOut })}</>
  }

  const messages = (
    <>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
    </>
  )

  const leave = (
    <button type="button" className="link" onClick={signOut} disabled={busy}>
      Sair e usar outra conta
    </button>
  )

  let screen: ReactNode
  if (step === 'loading') {
    screen = <p className="notice">A abrir…</p>
  } else if (step === 'second-step') {
    screen = (
      <form className="login" onSubmit={onCode} noValidate>
        <h1>Segundo passo</h1>
        <p className="lead">Abra a sua app autenticadora e escreva o código de 6 algarismos que ela mostra agora.</p>
        <CodeField value={code} onChange={setCode} />
        <button type="submit" disabled={busy}>
          Confirmar
        </button>
        {messages}
        {leave}
      </form>
    )
  } else if (enrolling) {
    const first = step === 'enroll-first'
    screen = (
      <form className="login" onSubmit={onCode} noValidate>
        <h1>{first ? 'Registar a app autenticadora' : 'Registar um segundo autenticador'}</h1>
        <p className="lead">
          {first
            ? 'Primeiro acesso: abra a app autenticadora (por exemplo, Google Authenticator, Microsoft Authenticator ou 1Password), leia este código QR e escreva o código de 6 algarismos que aparece.'
            : 'Falta um autenticador de reserva. Use outro aparelho ou outra app (por exemplo, o 1Password ou um iPad). Assim, se perder um, continua a conseguir entrar.'}
        </p>
        <p className="step-count">Autenticador {first ? 1 : 2} de 2</p>
        {enrollment ? (
          <div className="qr">
            <img src={enrollment.qrCode} alt="Código QR para a app autenticadora" width={180} height={180} />
            <p>
              Se não conseguir ler o código QR, escreva esta chave na app: <code>{enrollment.secret}</code>
            </p>
          </div>
        ) : (
          !error && <p className="notice">A preparar o código QR…</p>
        )}
        <CodeField value={code} onChange={setCode} />
        <button type="submit" disabled={busy || !enrollment}>
          Confirmar
        </button>
        {messages}
        {leave}
      </form>
    )
  } else if (view === 'forgot') {
    screen = (
      <form className="login" onSubmit={onForgot} noValidate>
        <h1>Recuperar a palavra-passe</h1>
        <p className="lead">Enviamos um código para o email da sua conta. Depois, escolha uma nova palavra-passe.</p>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <button type="submit" disabled={busy}>
          Enviar código
        </button>
        {messages}
        <BackToLogin onClick={() => (setView('login'), setError(null), setNotice(null))} />
      </form>
    )
  } else if (view === 'recovery') {
    screen = (
      <form className="login" onSubmit={onRecovery} noValidate>
        <h1>Nova palavra-passe</h1>
        <div className="field">
          <label htmlFor="recovery-code">Código do email</label>
          <input
            id="recovery-code"
            name="recovery-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="new-password">Nova palavra-passe</label>
          <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="repeat-password">Repetir a nova palavra-passe</label>
          <input id="repeat-password" type="password" autoComplete="new-password" value={repeated} onChange={(e) => setRepeated(e.target.value)} />
        </div>
        <button type="submit" disabled={busy}>
          Guardar a palavra-passe
        </button>
        {messages}
        <ShieldNote>A seguir pedimos o código da sua app autenticadora, como em cada entrada.</ShieldNote>
        <BackToLogin onClick={() => (setView('login'), setError(null), setNotice(null))} />
      </form>
    )
  } else {
    screen = (
      <form className="login" onSubmit={onLogin} noValidate>
        <h1>Entrar</h1>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <div className="field-row">
            <label htmlFor="password">Palavra-passe</label>
            <button type="button" className="link" onClick={() => (setView('forgot'), setError(null), setNotice(null))}>
              Esqueci-me da palavra-passe
            </button>
          </div>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <button type="submit" disabled={busy}>
          Entrar
        </button>
        {messages}
        <ShieldNote>
          A seguir pedimos o segundo passo: o <strong>código de 6 algarismos da sua app autenticadora</strong> (por exemplo,
          Google Authenticator, Microsoft Authenticator ou 1Password). É obrigatório, porque aqui há dados de saúde. A
          sessão fica aberta 7 dias neste computador.
        </ShieldNote>
      </form>
    )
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
        <div className="side-inner">
          {screen}
          <p className={`server server-${status}`} data-testid="server-status">
            <span className="dot" aria-hidden="true" />
            {STATUS_TEXT[status]}
          </p>
        </div>
      </main>
    </div>
  )
}

function BackToLogin({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="link" onClick={onClick}>
      Voltar a entrar
    </button>
  )
}

const DATE = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

/** A plain page after login, used when no page is given (the website's pages use Shell). */
export function Home({ name, endsAt, signOut }: { name: string | null; endsAt: Date; signOut: () => void }) {
  return (
    <div className="home">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-name topbar-name">
            <Logo size={28} />
            {__APP_NAME__}
          </div>
          <div className="topbar-user">
            {name && <span>{name}</span>}
            <button type="button" className="button-secondary" onClick={signOut}>
              Sair
            </button>
          </div>
        </div>
      </header>
      <main className="home-main">
        <h1>{name ? `Olá, ${name}` : 'Olá'}</h1>
        <p>Sessão aberta neste computador até {DATE.format(endsAt)}. "Sair" termina-a já.</p>
      </main>
    </div>
  )
}
