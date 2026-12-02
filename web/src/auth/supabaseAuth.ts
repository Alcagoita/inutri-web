import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js'
import { AuthFailure, SIGNED_OUT, secondStepTime, type AuthApi, type AuthState } from './auth'

type Ok<R> = R extends { data: infer D; error: null } ? D : never

/** Turns a Supabase error into an AuthFailure with its code; returns the data when there is none. */
function check<R extends { data: unknown; error: unknown }>(result: R): Ok<R> {
  const { data, error } = result
  if (!error) return data as Ok<R>
  if (isAuthRetryableFetchError(error)) throw new AuthFailure('network')
  const code = (error as { code?: string }).code ?? 'unknown'
  throw new AuthFailure(code, (error as Error).message)
}

/** The login on top of Supabase Auth, with MFA by authenticator app (TOTP). */
export function supabaseAuth(client: SupabaseClient): AuthApi {
  const auth = client.auth
  // Registrations run one after the other: when two start at once (React runs effects twice in
  // development), the second waits and clears the first's half-done one instead of clashing on its name.
  let enrolling: Promise<unknown> = Promise.resolve()

  return {
    async state(): Promise<AuthState> {
      const { session } = check(await auth.getSession())
      if (!session) return SIGNED_OUT
      const level = check(await auth.mfa.getAuthenticatorAssuranceLevel())
      const factors = check(await auth.mfa.listFactors())
      const methods = level.currentAuthenticationMethods.filter((m) => typeof m !== 'string')
      return {
        signedIn: true,
        aal: level.currentLevel === 'aal2' ? 'aal2' : 'aal1',
        secondStepAt: secondStepTime(methods),
        factors: factors.all
          .filter((f) => f.factor_type === 'totp' && f.status === 'verified')
          .map((f) => ({ id: f.id, name: f.friendly_name ?? 'Autenticador' })),
      }
    },

    async signIn(email, password) {
      check(await auth.signInWithPassword({ email, password }))
    },

    async isProfessional() {
      return check(await client.rpc('is_professional_account')) === true
    },

    async professionalName() {
      const rows = check(await client.from('professionals').select('name').limit(1)) as { name: string }[] | null
      return rows?.[0]?.name ?? null
    },

    enroll(name) {
      const next = enrolling.catch(() => undefined).then(async () => {
        // A registration left half-way blocks a new one with the same name: clear those first.
        const factors = check(await auth.mfa.listFactors())
        for (const f of factors.all.filter((f) => f.status === 'unverified')) {
          check(await auth.mfa.unenroll({ factorId: f.id }))
        }
        const data = check(await auth.mfa.enroll({ factorType: 'totp', friendlyName: name, issuer: __APP_NAME__ }))
        return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
      })
      enrolling = next
      return next
    },

    async verify(factorId, code) {
      check(await auth.mfa.challengeAndVerify({ factorId, code }))
    },

    async sendRecovery(email) {
      check(await auth.resetPasswordForEmail(email))
    },

    async verifyRecovery(email, code) {
      check(await auth.verifyOtp({ email, token: code, type: 'recovery' }))
    },

    async setPassword(password) {
      check(await auth.updateUser({ password }))
    },

    async signOut() {
      // Ends the session on the server too; the local copy goes even without a connection.
      const { error } = await auth.signOut()
      if (error) await auth.signOut({ scope: 'local' })
    },

    onChange(callback) {
      const { data } = auth.onAuthStateChange(() => {
        // Supabase asks not to call it again from inside this callback.
        setTimeout(callback, 0)
      })
      return () => data.subscription.unsubscribe()
    },
  }
}
