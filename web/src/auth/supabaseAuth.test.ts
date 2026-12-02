import type { SupabaseClient } from '@supabase/supabase-js'
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { supabaseAuth } from './supabaseAuth'

const ok = <T,>(data: T) => Promise.resolve({ data, error: null })

function fakeClient(over: Record<string, unknown> = {}) {
  const calls: string[] = []
  const auth = {
    getSession: () => ok({ session: { access_token: 'x' } }),
    signInWithPassword: () => ok({}),
    signOut: (opts?: { scope?: string }) => {
      calls.push(`signOut:${opts?.scope ?? 'global'}`)
      return Promise.resolve({ error: null })
    },
    mfa: {
      getAuthenticatorAssuranceLevel: () =>
        ok({
          currentLevel: 'aal2',
          currentAuthenticationMethods: [
            { method: 'password', timestamp: 100 },
            { method: 'totp', timestamp: 200 },
          ],
        }),
      listFactors: () =>
        ok({
          all: [
            { id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Autenticador 1' },
            { id: 'f2', factor_type: 'totp', status: 'unverified', friendly_name: 'Autenticador 2' },
            { id: 'f3', factor_type: 'phone', status: 'verified', friendly_name: 'Telefone' },
          ],
        }),
      unenroll: ({ factorId }: { factorId: string }) => (calls.push(`unenroll:${factorId}`), ok({})),
      enroll: () => ok({ id: 'f4', totp: { qr_code: 'data:qr', secret: 'S' } }),
    },
    ...over,
  }
  return { client: { auth, rpc: () => ok(true) } as unknown as SupabaseClient, calls }
}

describe('supabaseAuth', () => {
  it('reads the level, the second-step time and only verified authenticator apps', async () => {
    const state = await supabaseAuth(fakeClient().client).state()
    expect(state).toEqual({
      signedIn: true,
      aal: 'aal2',
      secondStepAt: 200,
      factors: [{ id: 'f1', name: 'Autenticador 1' }],
    })
  })

  it('is signed out without a session', async () => {
    const { client } = fakeClient({ getSession: () => ok({ session: null }) })
    expect((await supabaseAuth(client).state()).signedIn).toBe(false)
  })

  it('clears a half-done registration before a new one', async () => {
    const { client, calls } = fakeClient()
    const enrollment = await supabaseAuth(client).enroll('Autenticador 2')
    expect(calls).toEqual(['unenroll:f2'])
    expect(enrollment).toEqual({ factorId: 'f4', qrCode: 'data:qr', secret: 'S' })
  })

  it('passes the error code on, and a lost connection as "network"', async () => {
    const wrong = fakeClient({
      signInWithPassword: () => Promise.resolve({ data: {}, error: { code: 'invalid_credentials', message: 'x' } }),
    })
    await expect(supabaseAuth(wrong.client).signIn('a@exemplo.pt', 'b')).rejects.toMatchObject({ code: 'invalid_credentials' })
    const offline = fakeClient({
      signInWithPassword: () => Promise.resolve({ data: {}, error: new AuthRetryableFetchError('offline', 0) }),
    })
    await expect(supabaseAuth(offline.client).signIn('a@exemplo.pt', 'b')).rejects.toMatchObject({ code: 'network' })
  })

  it('signing out drops the local session even when the server cannot be reached', async () => {
    const { client, calls } = fakeClient({
      signOut: (opts?: { scope?: string }) => {
        calls.push(`signOut:${opts?.scope ?? 'global'}`)
        return Promise.resolve({ error: opts?.scope ? null : { code: 'network' } })
      },
    })
    await supabaseAuth(client).signOut()
    expect(calls).toEqual(['signOut:global', 'signOut:local'])
  })
})
