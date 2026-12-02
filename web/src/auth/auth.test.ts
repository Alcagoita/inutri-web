import {
  AuthFailure,
  SIGNED_OUT,
  authMessage,
  authenticatorName,
  cleanCode,
  isSixDigits,
  newPasswordProblem,
  nextStep,
  secondStepTime,
  sessionEndsAt,
  sessionExpired,
  verifyWithAny,
  type AuthApi,
  type AuthState,
} from './auth'

const NOW = 1_800_000_000
const DAY = 24 * 60 * 60
const one = [{ id: 'f1', name: 'Autenticador 1' }]
const two = [...one, { id: 'f2', name: 'Autenticador 2' }]
const signedIn = (over: Partial<AuthState>): AuthState => ({
  signedIn: true,
  aal: 'aal1',
  secondStepAt: null,
  factors: two,
  ...over,
})

describe('nextStep', () => {
  it('signed out shows the login', () => {
    expect(nextStep(SIGNED_OUT, false, NOW)).toBe('signed-out')
  })
  it('refuses accounts that are not a professional, before anything else', () => {
    expect(nextStep(signedIn({ factors: [] }), false, NOW)).toBe('not-professional')
  })
  it('first access registers the authenticator app', () => {
    expect(nextStep(signedIn({ factors: [] }), true, NOW)).toBe('enroll-first')
  })
  it('the password alone always asks for the second step', () => {
    expect(nextStep(signedIn({ aal: 'aal1', factors: one }), true, NOW)).toBe('second-step')
    expect(nextStep(signedIn({ aal: 'aal1' }), true, NOW)).toBe('second-step')
  })
  it('after the second step with one authenticator, asks for the reserve one', () => {
    expect(nextStep(signedIn({ aal: 'aal2', secondStepAt: NOW, factors: one }), true, NOW)).toBe('enroll-reserve')
  })
  it('two authenticators and the second step done: the website opens', () => {
    expect(nextStep(signedIn({ aal: 'aal2', secondStepAt: NOW - DAY }), true, NOW)).toBe('ready')
  })
  it('ends the session 7 days after the second step', () => {
    expect(nextStep(signedIn({ aal: 'aal2', secondStepAt: NOW - 7 * DAY }), true, NOW)).toBe('expired')
    expect(nextStep(signedIn({ aal: 'aal2', secondStepAt: null }), true, NOW)).toBe('expired')
  })
})

describe('session length', () => {
  it('is open until just before 7 days', () => {
    expect(sessionExpired(NOW - 7 * DAY + 1, NOW)).toBe(false)
    expect(sessionExpired(NOW - 7 * DAY, NOW)).toBe(true)
  })
  it('ends 7 days after the second step', () => {
    expect(sessionEndsAt(NOW).getTime()).toBe((NOW + 7 * DAY) * 1000)
  })
  it('takes the latest TOTP step from the sign-in methods', () => {
    expect(
      secondStepTime([
        { method: 'password', timestamp: 10 },
        { method: 'totp', timestamp: 20 },
        { method: 'totp', timestamp: 30 },
      ]),
    ).toBe(30)
    expect(secondStepTime([{ method: 'password', timestamp: 10 }])).toBeNull()
  })
})

describe('codes and passwords', () => {
  it('keeps only the digits of a typed code', () => {
    expect(cleanCode(' 123 456 ')).toBe('123456')
    expect(isSixDigits('123456')).toBe(true)
    expect(isSixDigits('12345')).toBe(false)
    expect(isSixDigits('1234567')).toBe(false)
  })
  it('asks for at least 10 characters and the same password twice', () => {
    expect(newPasswordProblem('curta', 'curta')).toMatch('10 caracteres')
    expect(newPasswordProblem('palavra-passe-1', 'palavra-passe-2')).toMatch('não são iguais')
    expect(newPasswordProblem('palavra-passe-1', 'palavra-passe-1')).toBeNull()
  })
  it('names authenticators in order, skipping names in use', () => {
    expect(authenticatorName([])).toBe('Autenticador 1')
    expect(authenticatorName(one)).toBe('Autenticador 2')
    expect(authenticatorName([{ id: 'x', name: 'Autenticador 2' }])).toBe('Autenticador 3')
  })
})

describe('messages', () => {
  it('turns server errors into sober Portuguese', () => {
    expect(authMessage(new AuthFailure('invalid_credentials'))).toBe('Email ou palavra-passe errados.')
    expect(authMessage(new AuthFailure('mfa_verification_failed'))).toMatch('Código errado')
    expect(authMessage(new AuthFailure('network'))).toMatch('Sem ligação')
  })
  it('never shows the raw server text', () => {
    expect(authMessage(new AuthFailure('weird', 'Internal: stack trace'))).toBe('Não foi possível concluir. Tente de novo.')
    expect(authMessage(new Error('boom'))).toBe('Não foi possível concluir. Tente de novo.')
  })
})

describe('verifyWithAny', () => {
  const apiAccepting = (good: string) => {
    const tried: string[] = []
    const api = {
      verify: async (id: string) => {
        tried.push(id)
        if (id !== good) throw new AuthFailure('mfa_verification_failed')
      },
    } as unknown as AuthApi
    return { api, tried }
  }

  it('tries each authenticator until one accepts the code', async () => {
    const { api, tried } = apiAccepting('f2')
    await verifyWithAny(api, two, '123456')
    expect(tried).toEqual(['f1', 'f2'])
  })
  it('fails as a wrong code when none accepts it', async () => {
    const { api } = apiAccepting('none')
    await expect(verifyWithAny(api, two, '123456')).rejects.toMatchObject({ code: 'mfa_verification_failed' })
  })
  it('stops at other errors', async () => {
    const tried: string[] = []
    const api = {
      verify: async (id: string) => {
        tried.push(id)
        throw new AuthFailure('network')
      },
    } as unknown as AuthApi
    await expect(verifyWithAny(api, two, '123456')).rejects.toMatchObject({ code: 'network' })
    expect(tried).toEqual(['f1'])
  })
})
