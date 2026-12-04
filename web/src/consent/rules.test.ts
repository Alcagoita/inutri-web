// Rules of the consent Edge Functions (supabase/functions/request-consent and consent-link). Made-up data only.
import {
  CONSENT_TEXT,
  canRequest,
  consentEmail,
  consentLink,
  expiresAt,
  isToken,
  linkState,
  readLinkBody,
  readPatientId,
  tokenFromBytes,
} from '../../../supabase/functions/_shared/consent'

const id = '10000000-0000-0000-0000-000000000001'

describe('asking by email', () => {
  it('takes only a patient id', () => {
    expect(readPatientId({ patientId: id })).toBe(id)
    expect(readPatientId({ patientId: 'x' })).toBeNull()
    expect(readPatientId(null)).toBeNull()
  })

  it('only for her own patient with an email and no consent yet', () => {
    expect(canRequest(null, false)).toEqual({ ok: false, status: 404, code: 'not_found' })
    expect(canRequest({ email: null }, false)).toEqual({ ok: false, status: 409, code: 'no_email' })
    expect(canRequest({ email: '  ' }, false)).toEqual({ ok: false, status: 409, code: 'no_email' })
    expect(canRequest({ email: 'eva.l@exemplo.pt' }, true)).toEqual({ ok: false, status: 409, code: 'already_consented' })
    expect(canRequest({ email: 'eva.l@exemplo.pt' }, false)).toBeNull()
  })

  it('makes a 43-character token from 32 random bytes', () => {
    const token = tokenFromBytes(new Uint8Array(32).fill(255))
    expect(token).toHaveLength(43)
    expect(isToken(token)).toBe(true)
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(isToken('curto')).toBe(false)
  })

  it('puts the token after the #, so it never reaches a server log', () => {
    expect(consentLink('https://inutri.pages.dev/', 'abc')).toBe('https://inutri.pages.dev/#/consentimento/abc')
  })

  it('the link works for 14 days', () => {
    expect(expiresAt(new Date('2026-12-04T10:00:00Z')).toISOString()).toBe('2026-12-18T10:00:00.000Z')
  })

  it('the email has the text and the link, but no name and no health data', () => {
    const email = consentEmail('https://inutri.pages.dev/#/consentimento/abc', new Date('2026-12-18T10:00:00Z'))
    expect(email.subject).toBe('Pedido de consentimento')
    for (const p of CONSENT_TEXT.paragraphs) expect(email.text).toContain(p)
    expect(email.text).toContain('https://inutri.pages.dev/#/consentimento/abc')
    expect(email.text).toContain('válido até 18 de dezembro de 2026')
    expect(email.html).toContain('href="https://inutri.pages.dev/#/consentimento/abc"')
    expect(email.text).not.toMatch(/Eva|peso|kg|GLP/i)
  })

  it('the text is marked provisional until the lawyer’s text arrives', () => {
    expect(CONSENT_TEXT.provisional).toBe(true)
    expect(CONSENT_TEXT.paragraphs[0]).toMatch(/provisório/)
    expect(JSON.stringify(CONSENT_TEXT)).not.toMatch(/milagre|rápido|dose recomendada/i)
  })
})

describe('the link', () => {
  const token = tokenFromBytes(new Uint8Array(32))
  it('reads only a well-formed token and an action', () => {
    expect(readLinkBody({ token, action: 'check' })).toEqual({ token, action: 'check' })
    expect(readLinkBody({ token, action: 'delete' })).toBeNull()
    expect(readLinkBody({ token: 'x', action: 'accept' })).toBeNull()
  })

  it('says whether a request is ready, used, expired or unknown', () => {
    const now = new Date('2026-12-04T10:00:00Z')
    expect(linkState(null, now)).toBe('invalid')
    expect(linkState({ used_at: '2026-12-03T10:00:00Z', expires_at: '2026-12-10T10:00:00Z' }, now)).toBe('used')
    expect(linkState({ used_at: null, expires_at: '2026-12-04T10:00:00Z' }, now)).toBe('expired')
    expect(linkState({ used_at: null, expires_at: '2026-12-10T10:00:00Z' }, now)).toBe('ready')
  })
})
