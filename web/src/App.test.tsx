import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { AuthFailure, SIGNED_OUT, type AuthApi, type AuthState, type Factor } from './auth/auth'

const NOW = 1_800_000_000
const DAY = 24 * 60 * 60
// Made-up accounts and codes only.
const PROF = { email: 'prof.teste@exemplo.pt', password: 'palavra-passe-de-teste' }
const GOOD_CODE = '123456'

/** An in-memory login server with one professional and one patient account. */
function fakeServer(start: { factors?: number; aal?: 'aal1' | 'aal2'; secondStepAt?: number | null; signedIn?: boolean } = {}) {
  const s = {
    signedIn: start.signedIn ?? false,
    email: start.signedIn ? PROF.email : '',
    aal: start.aal ?? ('aal1' as 'aal1' | 'aal2'),
    secondStepAt: start.secondStepAt ?? (null as number | null),
    factors: Array.from({ length: start.factors ?? 0 }, (_, i) => ({ id: `f${i + 1}`, name: `Autenticador ${i + 1}` })) as Factor[],
    pending: null as Factor | null,
    password: PROF.password,
    recoverySent: [] as string[],
    signOuts: 0,
  }
  const listeners = new Set<() => void>()
  const api: AuthApi = {
    async state(): Promise<AuthState> {
      return s.signedIn ? { signedIn: true, aal: s.aal, secondStepAt: s.secondStepAt, factors: [...s.factors] } : SIGNED_OUT
    },
    async signIn(email, password) {
      const known = (email === PROF.email && password === s.password) || (email === 'paciente@exemplo.pt' && password === 'outra-palavra-passe')
      if (!known) throw new AuthFailure('invalid_credentials')
      Object.assign(s, { signedIn: true, email, aal: 'aal1', secondStepAt: null })
    },
    async isProfessional() {
      return s.signedIn && s.email === PROF.email
    },
    async professionalName() {
      return s.aal === 'aal2' ? 'Prof Teste' : null
    },
    async enroll(name) {
      s.pending = { id: `f${s.factors.length + 1}`, name }
      return { factorId: s.pending.id, qrCode: 'data:image/svg+xml;utf-8,<svg/>', secret: 'SEGREDOINVENTADO' }
    },
    async verify(factorId, code) {
      if (code !== GOOD_CODE) throw new AuthFailure('mfa_verification_failed')
      if (s.pending?.id === factorId) {
        s.factors.push(s.pending)
        s.pending = null
      }
      Object.assign(s, { aal: 'aal2', secondStepAt: NOW })
    },
    async sendRecovery(email) {
      s.recoverySent.push(email)
    },
    async verifyRecovery(email, code) {
      if (code !== '654321') throw new AuthFailure('otp_expired')
      Object.assign(s, { signedIn: true, email, aal: 'aal1', secondStepAt: null })
    },
    async setPassword(password) {
      if (s.factors.length > 0 && s.aal !== 'aal2') throw new AuthFailure('insufficient_aal')
      s.password = password
    },
    async signOut() {
      Object.assign(s, { signedIn: false, aal: 'aal1', secondStepAt: null })
      s.signOuts++
    },
    onChange(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  }
  return { api, s }
}

function renderApp(api: AuthApi | null) {
  return render(<App api={api} check={() => Promise.resolve('connected')} now={() => NOW} />)
}

async function signIn(email = PROF.email, password = PROF.password) {
  await userEvent.type(await screen.findByLabelText('Email'), email)
  await userEvent.type(screen.getByLabelText('Palavra-passe'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

async function typeCode(code: string) {
  await userEvent.type(await screen.findByLabelText('Código da app autenticadora'), code)
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
}

describe('entry screen', () => {
  it('shows the app name, the login form, the second-step note and the server status', async () => {
    renderApp(fakeServer().api)
    expect(screen.getByText(__APP_NAME__)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.getByText(/código de 6 algarismos da sua app autenticadora/)).toBeInTheDocument()
    expect(await screen.findByText('Ligado ao servidor')).toBeInTheDocument()
  })

  it('says the server is not set up instead of sending anything', async () => {
    renderApp(null)
    await signIn()
    expect(screen.getByRole('alert')).toHaveTextContent('ainda não está configurado')
  })

  it('a wrong password stays on the login', async () => {
    renderApp(fakeServer().api)
    await signIn(PROF.email, 'errada-errada')
    expect(await screen.findByRole('alert')).toHaveTextContent('Email ou palavra-passe errados.')
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
  })
})

describe('second step', () => {
  it('the password alone always asks for the authenticator code; nothing of the website shows', async () => {
    renderApp(fakeServer({ factors: 2 }).api)
    await signIn()
    expect(await screen.findByRole('heading', { name: 'Segundo passo' })).toBeInTheDocument()
    expect(screen.queryByText(/Olá/)).not.toBeInTheDocument()
  })

  it('a wrong code stays on the second step', async () => {
    renderApp(fakeServer({ factors: 2 }).api)
    await signIn()
    await typeCode('000000')
    expect(await screen.findByRole('alert')).toHaveTextContent('Código errado')
    expect(screen.getByRole('heading', { name: 'Segundo passo' })).toBeInTheDocument()
  })

  it('the right code opens the website until 7 days later', async () => {
    renderApp(fakeServer({ factors: 2 }).api)
    await signIn()
    await typeCode('123 456')
    expect(await screen.findByRole('heading', { name: 'Olá, Prof Teste' })).toBeInTheDocument()
    expect(screen.getByText(/Sessão aberta neste computador até/)).toBeInTheDocument()
  })
})

describe('first access', () => {
  it('registers the authenticator app, then a reserve one, then opens the website', async () => {
    const { api, s } = fakeServer()
    renderApp(api)
    await signIn()
    expect(await screen.findByRole('heading', { name: 'Registar a app autenticadora' })).toBeInTheDocument()
    expect(await screen.findByAltText('Código QR para a app autenticadora')).toBeInTheDocument()
    expect(screen.getByText('SEGREDOINVENTADO')).toBeInTheDocument()
    await typeCode(GOOD_CODE)
    expect(await screen.findByRole('heading', { name: 'Registar um segundo autenticador' })).toBeInTheDocument()
    expect(screen.getByText('Autenticador 2 de 2')).toBeInTheDocument()
    await screen.findByAltText('Código QR para a app autenticadora')
    await typeCode(GOOD_CODE)
    expect(await screen.findByRole('heading', { name: 'Olá, Prof Teste' })).toBeInTheDocument()
    expect(s.factors.map((f) => f.name)).toEqual(['Autenticador 1', 'Autenticador 2'])
  })

  it('without the reserve authenticator the website stays closed', async () => {
    renderApp(fakeServer({ signedIn: true, factors: 1, aal: 'aal2', secondStepAt: NOW }).api)
    expect(await screen.findByRole('heading', { name: 'Registar um segundo autenticador' })).toBeInTheDocument()
    expect(screen.queryByText(/Olá/)).not.toBeInTheDocument()
  })
})

describe('session', () => {
  it('refuses accounts that are not the professional and signs them out', async () => {
    const { api, s } = fakeServer()
    renderApp(api)
    await signIn('paciente@exemplo.pt', 'outra-palavra-passe')
    expect(await screen.findByRole('status')).toHaveTextContent('Esta conta não tem acesso ao website')
    expect(s.signedIn).toBe(false)
  })

  it('ends after 7 days on the same computer', async () => {
    const { api, s } = fakeServer({ signedIn: true, factors: 2, aal: 'aal2', secondStepAt: NOW - 7 * DAY })
    renderApp(api)
    expect(await screen.findByRole('status')).toHaveTextContent('A sessão terminou ao fim de 7 dias')
    expect(s.signedIn).toBe(false)
  })

  it('stays open within 7 days, and "Sair" ends it', async () => {
    const { api, s } = fakeServer({ signedIn: true, factors: 2, aal: 'aal2', secondStepAt: NOW - 6 * DAY })
    renderApp(api)
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }))
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument()
    expect(s.signedIn).toBe(false)
    expect(s.signOuts).toBe(1)
  })
})

describe('forgotten password', () => {
  async function askForCode() {
    await userEvent.click(await screen.findByRole('button', { name: 'Esqueci-me da palavra-passe' }))
    await userEvent.type(screen.getByLabelText('Email'), PROF.email)
    await userEvent.click(screen.getByRole('button', { name: 'Enviar código' }))
  }
  async function typeNewPassword(code: string, password: string, repeated = password) {
    await userEvent.type(await screen.findByLabelText('Código do email'), code)
    await userEvent.type(screen.getByLabelText('Nova palavra-passe'), password)
    await userEvent.type(screen.getByLabelText('Repetir a nova palavra-passe'), repeated)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar a palavra-passe' }))
  }

  it('sends a recovery email without saying whether the account exists', async () => {
    const { api, s } = fakeServer({ factors: 2 })
    renderApp(api)
    await askForCode()
    expect(s.recoverySent).toEqual([PROF.email])
    expect(await screen.findByRole('status')).toHaveTextContent('Se este email tiver conta, enviámos um código')
  })

  it('changes the password only after the second step', async () => {
    const { api, s } = fakeServer({ factors: 2 })
    renderApp(api)
    await askForCode()
    await typeNewPassword('654321', 'nova-palavra-passe')
    expect(await screen.findByRole('heading', { name: 'Segundo passo' })).toBeInTheDocument()
    expect(s.password).toBe(PROF.password)
    await typeCode(GOOD_CODE)
    await screen.findByRole('heading', { name: 'Olá, Prof Teste' })
    expect(s.password).toBe('nova-palavra-passe')
  })

  it('checks the new password before sending it', async () => {
    const { api, s } = fakeServer({ factors: 2 })
    renderApp(api)
    await askForCode()
    await typeNewPassword('654321', 'curta')
    expect(screen.getByRole('alert')).toHaveTextContent('pelo menos 10 caracteres')
    expect(s.signedIn).toBe(false)
  })

  it('a wrong email code says so', async () => {
    renderApp(fakeServer({ factors: 2 }).api)
    await askForCode()
    await typeNewPassword('111111', 'nova-palavra-passe')
    expect(await screen.findByRole('alert')).toHaveTextContent('O código do email está errado ou já expirou')
  })
})

describe('waiting for the server', () => {
  it('shows nothing of the website while it checks the session', async () => {
    let release: (s: AuthState) => void = () => {}
    const { api } = fakeServer()
    api.state = () => new Promise((r) => (release = r))
    renderApp(api)
    expect(screen.getByText('A abrir…')).toBeInTheDocument()
    release(SIGNED_OUT)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Entrar' })).toBeInTheDocument())
  })
})
