import { passwordProblem, readPasswordLink, requestRecovery, setPassword } from './password'

function fakeClient(over: { verify?: object; update?: object } = {}) {
  const calls: string[] = []
  const client = {
    auth: {
      verifyOtp: async () => (calls.push('verify'), over.verify ?? { error: null }),
      updateUser: async () => (calls.push('update'), over.update ?? { error: null }),
      signOut: async () => (calls.push('signOut'), { error: null }),
      resetPasswordForEmail: async (email: string, opts: { redirectTo: string }) => (calls.push(`reset:${email}:${opts.redirectTo}`), { error: null }),
    },
  }
  return { client: client as never, calls }
}

describe('readPasswordLink', () => {
  it('reads invite and recovery links', () => {
    expect(readPasswordLink('?token_hash=abc&type=invite')).toEqual({ tokenHash: 'abc', type: 'invite' })
    expect(readPasswordLink('?token_hash=abc&type=recovery')?.type).toBe('recovery')
  })
  it('refuses missing token or other types', () => {
    expect(readPasswordLink('')).toBeNull()
    expect(readPasswordLink('?type=invite')).toBeNull()
    expect(readPasswordLink('?token_hash=abc&type=magiclink')).toBeNull()
  })
})

describe('passwordProblem', () => {
  it('needs 10 characters and a matching repeat', () => {
    expect(passwordProblem('curta', 'curta')).toMatch(/10 caracteres/)
    expect(passwordProblem('uma-palavra-longa', 'outra-palavra-longa')).toMatch(/não são iguais/)
    expect(passwordProblem('uma-palavra-longa', 'uma-palavra-longa')).toBeNull()
  })
})

describe('setPassword', () => {
  const link = { tokenHash: 'abc', type: 'invite' as const }
  it('verifies the link, saves the password and signs out', async () => {
    const { client, calls } = fakeClient()
    expect(await setPassword(client, link, 'uma-palavra-longa')).toBe('done')
    expect(calls).toEqual(['verify', 'update', 'signOut'])
  })
  it('stops when the link is not valid', async () => {
    const { client, calls } = fakeClient({ verify: { error: new Error('expired') } })
    expect(await setPassword(client, link, 'uma-palavra-longa')).toBe('link-invalid')
    expect(calls).toEqual(['verify'])
  })
  it('reports a failed save', async () => {
    const { client } = fakeClient({ update: { error: new Error('weak') } })
    expect(await setPassword(client, link, 'uma-palavra-longa')).toBe('failed')
  })
})

describe('requestRecovery', () => {
  it('asks for the email to come back to the password page', async () => {
    const { client, calls } = fakeClient()
    await requestRecovery(client, ' a@b.pt ', 'https://x.pages.dev')
    expect(calls).toEqual(['reset:a@b.pt:https://x.pages.dev/palavra-passe'])
  })
})
