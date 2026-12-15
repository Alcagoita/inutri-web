// Rules of the public-booking Edge Function (supabase/functions/public-booking). Made-up data only.
import {
  bookingLink, confirmEmail, confirmLink, isPhone, readBookingCall, refusalFor, refusedState, senderAddress, validateContact,
} from '../../../supabase/functions/_shared/booking'

const ID = '30000000-0000-0000-0000-000000000001'
const TOKEN = 'a'.repeat(43)
const request = {
  action: 'request', slug: 'nutri-exemplo', consultTypeId: ID, locationId: ID, startsAt: '2026-12-14T10:00:00+00:00',
  name: ' Marta Inventada ', email: 'Marta@Exemplo.pt', phone: '910 000 000', note: '', privacyVersion: 'v1',
}

describe('readBookingCall', () => {
  it('reads the three calls and tidies the contacts', () => {
    expect(readBookingCall({ action: 'page', slug: 'nutri-exemplo' }, 'v1')).toEqual({ action: 'page', slug: 'nutri-exemplo' })
    expect(readBookingCall({ action: 'confirm', token: TOKEN }, 'v1')).toEqual({ action: 'confirm', token: TOKEN })
    expect(readBookingCall(request, 'v1')).toMatchObject({
      action: 'request',
      request: { name: 'Marta Inventada', email: 'marta@exemplo.pt', startsAt: '2026-12-14T10:00:00.000Z' },
    })
  })

  it('refuses anything else, and a policy version that is not the current one', () => {
    for (const body of [
      null, {}, { action: 'page', slug: 'Com Espaços' }, { action: 'confirm', token: 'x' },
      { ...request, consultTypeId: 'x' }, { ...request, startsAt: 'amanhã' }, { ...request, email: 'marta' },
      { ...request, phone: '123' }, { ...request, note: 'a'.repeat(501) }, { ...request, name: 3 },
    ])
      expect(readBookingCall(body, 'v1')).toBeNull()
    expect(readBookingCall(request, 'v2')).toBeNull()
    expect(readBookingCall({ ...request, privacyVersion: undefined }, 'v1')).toBeNull()
  })
})

describe('contacts', () => {
  it('accepts phone numbers as people write them', () => {
    for (const ok of ['910000000', '+351 910 000 000', '(21) 000-0000']) expect(isPhone(ok)).toBe(true)
    for (const bad of ['', '12345', 'abc910000000', '1'.repeat(16)]) expect(isPhone(bad)).toBe(false)
  })

  it('says what is missing', () => {
    expect(validateContact({ name: ' ', email: 'x', phone: '', note: '' })).toEqual({
      errors: { name: expect.any(String), email: expect.any(String), phone: expect.any(String) },
    })
  })
})

describe('answers', () => {
  it('turns the database errors into refusals', () => {
    expect(refusalFor('PT404').code).toBe('no_page')
    expect(refusalFor('PT409').code).toBe('taken')
    expect(refusalFor('PT429').code).toBe('too_many')
    expect(refusalFor('42501').code).toBe('failed')
  })

  it('explains a link that confirmed nothing', () => {
    const now = new Date('2026-12-14T10:00:00Z')
    const later = '2026-12-14T12:00:00Z'
    expect(refusedState(null, now)).toBe('invalid')
    expect(refusedState({ email_confirmed_at: '2026-12-14T09:00:00Z', expires_at: later }, now)).toBe('already')
    expect(refusedState({ email_confirmed_at: null, expires_at: later }, now)).toBe('taken')
    expect(refusedState({ email_confirmed_at: null, expires_at: '2026-12-14T09:00:00Z' }, now)).toBe('invalid')
  })

  it("prefers the address the caller cannot set", () => {
    expect(senderAddress(new Headers({ 'cf-connecting-ip': '192.0.2.1', 'x-forwarded-for': '198.51.100.7' }))).toBe('192.0.2.1')
    expect(senderAddress(new Headers({ 'x-forwarded-for': '198.51.100.7, 192.0.2.1' }))).toBe('198.51.100.7')
    expect(senderAddress(new Headers())).toBeNull()
  })
})

describe('confirmEmail', () => {
  it('has the day, the time and the link, with the token after the #, and no health data', () => {
    const link = confirmLink('https://site.example/', 'nutri-exemplo', TOKEN)
    expect(link).toBe(`${bookingLink('https://site.example', 'nutri-exemplo')}/confirmar/${TOKEN}`)
    expect(new URL(link).pathname).toBe('/')
    const email = confirmEmail('2026-12-14T10:00:00.000Z', link)
    expect(email.text).toContain('14 de dezembro às 10h')
    expect(email.text).toContain(link)
    expect(email.html).toContain(`href="${link}"`)
    expect(email.text).not.toMatch(/Marta|peso|medica|dose|glp|sa[uú]de|milagre|r[aá]pid/i)
  })
})
