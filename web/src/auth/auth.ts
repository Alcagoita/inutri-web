// Login of the professional (INU-6): email and password, then a required second step with an
// authenticator app (TOTP). The rules here are pure so they can be tested without a server.

/** The session lasts 7 days on the same computer (docs/decisoes.md, 24 November 2026). */
export const SESSION_DAYS = 7
const SESSION_SECONDS = SESSION_DAYS * 24 * 60 * 60

/** The professional registers two authenticators, so losing one does not lock her out (INU-37). */
export const AUTHENTICATORS_NEEDED = 2

/** Same minimum as supabase/config.jsonc (auth.minimum_password_length). */
export const MIN_PASSWORD_LENGTH = 10

export interface Factor {
  id: string
  name: string
}

/** What the server says about the current session. */
export interface AuthState {
  signedIn: boolean
  /** 'aal2' once the second step is done in this session. */
  aal: 'aal1' | 'aal2' | null
  /** When the second step was done (seconds since 1970), or null. */
  secondStepAt: number | null
  /** Verified authenticator apps of this account. */
  factors: Factor[]
}

export const SIGNED_OUT: AuthState = { signedIn: false, aal: null, secondStepAt: null, factors: [] }

export interface Enrollment {
  factorId: string
  /** QR code image (a data: address) for the authenticator app. */
  qrCode: string
  /** The same key, to type by hand when the camera can't read the QR code. */
  secret: string
}

/** The server side of the login. `supabaseAuth` is the real one; tests use a fake. */
export interface AuthApi {
  state(): Promise<AuthState>
  signIn(email: string, password: string): Promise<void>
  /** Whether the signed-in account is a professional (works before the second step). */
  isProfessional(): Promise<boolean>
  /** The professional's name; readable only after the second step. */
  professionalName(): Promise<string | null>
  enroll(name: string): Promise<Enrollment>
  verify(factorId: string, code: string): Promise<void>
  sendRecovery(email: string): Promise<void>
  /** Checks the code from the recovery email; on success the session is signed in (aal1). */
  verifyRecovery(email: string, code: string): Promise<void>
  setPassword(password: string): Promise<void>
  signOut(): Promise<void>
  /** Calls back when the session changes elsewhere (another tab, token refresh, sign-out). */
  onChange(callback: () => void): () => void
}

export type Step =
  | 'signed-out'
  | 'not-professional'
  | 'expired'
  | 'enroll-first'
  | 'second-step'
  | 'enroll-reserve'
  | 'ready'

/** Which screen comes next. Nothing of the website shows before 'ready'. */
export function nextStep(state: AuthState, isProfessional: boolean, nowSeconds: number): Step {
  if (!state.signedIn) return 'signed-out'
  if (!isProfessional) return 'not-professional'
  if (state.factors.length === 0) return 'enroll-first'
  if (state.aal !== 'aal2') return 'second-step'
  if (sessionExpired(state.secondStepAt, nowSeconds)) return 'expired'
  if (state.factors.length < AUTHENTICATORS_NEEDED) return 'enroll-reserve'
  return 'ready'
}

/** The session ends 7 days after the second step, also in the database (has_second_step()). */
export function sessionExpired(secondStepAt: number | null, nowSeconds: number): boolean {
  return secondStepAt === null || nowSeconds - secondStepAt >= SESSION_SECONDS
}

/** When the session ends, for "A sessão fica aberta até …". */
export function sessionEndsAt(secondStepAt: number): Date {
  return new Date((secondStepAt + SESSION_SECONDS) * 1000)
}

/** The latest TOTP step among the session's sign-in methods. */
export function secondStepTime(methods: { method: string; timestamp: number }[]): number | null {
  const totp = methods.filter((m) => m.method === 'totp').map((m) => m.timestamp)
  return totp.length ? Math.max(...totp) : null
}

/** Keeps the digits of a typed code ("123 456" → "123456"). */
export function cleanCode(typed: string): string {
  return typed.replace(/\D/g, '')
}

export function isSixDigits(code: string): boolean {
  return /^\d{6}$/.test(code)
}

/** Null when the new password can be used, or what to fix. */
export function newPasswordProblem(password: string, repeated: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH)
    return `A palavra-passe precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`
  if (password !== repeated) return 'As duas palavras-passe não são iguais.'
  return null
}

/** A plain name for each authenticator, so a lost one can be found later. */
export function authenticatorName(existing: Factor[]): string {
  const taken = new Set(existing.map((f) => f.name))
  for (let n = existing.length + 1; ; n++) {
    const name = `Autenticador ${n}`
    if (!taken.has(name)) return name
  }
}

/** An error from the server, with the Supabase error code when there is one. */
export class AuthFailure extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code)
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email ou palavra-passe errados.',
  mfa_verification_failed: 'Código errado ou fora de tempo. Escreva o código que a app mostra agora.',
  mfa_challenge_expired: 'O pedido expirou. Escreva o código que a app mostra agora.',
  otp_expired: 'O código do email está errado ou já expirou. Peça outro.',
  over_request_rate_limit: 'Demasiadas tentativas. Espere um pouco e tente de novo.',
  over_email_send_rate_limit: 'Já enviámos um email há pouco. Espere um pouco antes de pedir outro.',
  weak_password: `Palavra-passe fraca: use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  same_password: 'Escolha uma palavra-passe diferente da anterior.',
  network: 'Sem ligação ao servidor. Verifique a internet e tente de novo.',
  not_configured: 'O servidor ainda não está configurado neste website.',
}

/** A sober message for the professional; never the raw server text. */
export function authMessage(error: unknown): string {
  const code = error instanceof AuthFailure ? error.code : ''
  return MESSAGES[code] ?? 'Não foi possível concluir. Tente de novo.'
}

/**
 * Checks a code against the account's authenticators. Each app has its own key, so the code is
 * tried on each one until one accepts it.
 */
export async function verifyWithAny(api: AuthApi, factors: Factor[], code: string): Promise<void> {
  let last: unknown = new AuthFailure('mfa_verification_failed')
  for (const factor of factors) {
    try {
      await api.verify(factor.id, code)
      return
    } catch (error) {
      if (!(error instanceof AuthFailure) || error.code !== 'mfa_verification_failed') throw error
      last = error
    }
  }
  throw last
}
