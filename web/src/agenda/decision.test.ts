// Rules of the decide-appointment and waitlist-offer-email Edge Functions (supabase/functions). Made-up data only.
import { decisionEmail, MESSAGE_MAX, offerEmail, readDecision, readOffer, sameSecret, whenLabel, whereLabel } from '../../../supabase/functions/_shared/appointments'

const ID = '0b6f2f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
// Health data and advice never go in an email (CLAUDE.md rules 11 and 12).
const FORBIDDEN = /peso|medi[cç]|dose|glp|ozempic|wegovy|mounjaro|kg\b|cintura|anca|plano|feedback|cl[ií]nic|sa[uú]de|emagrec|milagre|r[aá]pid/i

describe('readDecision', () => {
  it('reads the id and the decision, and keeps a message only with a refusal', () => {
    expect(readDecision({ appointmentId: ID, decision: 'confirmed', message: 'Até já' })).toEqual({
      appointmentId: ID, decision: 'confirmed', message: null, patient: null,
    })
    expect(readDecision({ appointmentId: ID, decision: 'declined', message: '  Nesse dia não posso.  ' })).toEqual({
      appointmentId: ID, decision: 'declined', message: 'Nesse dia não posso.', patient: null,
    })
    expect(readDecision({ appointmentId: ID, decision: 'declined', message: '   ' })).toMatchObject({ message: null })
    expect(readDecision({ appointmentId: ID, decision: 'declined' })).toMatchObject({ message: null })
  })

  it('keeps the patient of a public request only when approving (INU-98)', () => {
    expect(readDecision({ appointmentId: ID, decision: 'confirmed', patient: 'new' })).toMatchObject({ patient: 'new' })
    expect(readDecision({ appointmentId: ID, decision: 'confirmed', patient: ID })).toMatchObject({ patient: ID })
    expect(readDecision({ appointmentId: ID, decision: 'declined', patient: 'new' })).toMatchObject({ patient: null })
    expect(readDecision({ appointmentId: ID, decision: 'confirmed', patient: 'outra' })).toBeNull()
  })

  it('refuses anything else', () => {
    expect(readDecision(null)).toBeNull()
    expect(readDecision({ appointmentId: 'x', decision: 'confirmed' })).toBeNull()
    expect(readDecision({ appointmentId: ID, decision: 'cancelled' })).toBeNull()
    expect(readDecision({ appointmentId: ID, decision: 'declined', message: 3 })).toBeNull()
    expect(readDecision({ appointmentId: ID, decision: 'declined', message: 'a'.repeat(MESSAGE_MAX + 1) })).toBeNull()
  })
})

describe('decisionEmail', () => {
  it('says the day and the time in Lisbon, winter and summer', () => {
    expect(whenLabel('2026-12-12T10:00:00.000Z')).toBe('12 de dezembro às 10h')
    expect(whenLabel('2027-06-03T08:30:00.000Z')).toBe('3 de junho às 9h30')
  })

  it('says where: the office, or online without the link', () => {
    expect(whereLabel({ kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1, Lisboa' })).toBe(
      'Consultório Exemplo, Rua Inventada 1, Lisboa',
    )
    expect(whereLabel({ kind: 'online', name: 'Sala', address: null })).toBe('Online. O link da videochamada está na app.')
    expect(whereLabel(null)).toBeNull()
  })

  it('confirms with the day, the time and the place', () => {
    const email = decisionEmail('confirmed', '2026-12-12T10:00:00.000Z', { kind: 'in_person', name: 'Consultório Exemplo', address: 'Rua Inventada 1' })
    expect(email.subject).toBe('A tua consulta foi confirmada')
    expect(email.text).toContain('A tua consulta de 12 de dezembro às 10h foi confirmada.')
    expect(email.text).toContain('Local: Consultório Exemplo, Rua Inventada 1')
    expect(email.html).toContain('<p>A tua consulta de 12 de dezembro às 10h foi confirmada.</p>')
  })

  it('declines without the message, which only the app shows, and without health data', () => {
    const confirmed = decisionEmail('confirmed', '2026-12-12T10:00:00.000Z', { kind: 'online', name: 'Sala', address: null })
    const declined = decisionEmail('declined', '2026-12-12T10:00:00.000Z', null)
    expect(declined.text).toContain('Não foi possível confirmar o teu pedido de consulta de 12 de dezembro às 10h.')
    expect(declined.text).toContain('Abre a app')
    for (const e of [confirmed, declined]) {
      expect(`${e.subject} ${e.text}`).not.toMatch(FORBIDDEN)
      expect(e.text).not.toMatch(/https?:/)
    }
  })

  it('never sends someone from the public page to the app (INU-98)', () => {
    const at = '2026-12-12T10:00:00.000Z'
    const online = decisionEmail('confirmed', at, { kind: 'online', name: 'Sala', address: null }, null)
    const declined = decisionEmail('declined', at, null, 'https://site.example/#/marcar/exemplo')
    const noAddress = decisionEmail('declined', at, null, null)
    expect(online.text).toContain('A nutricionista envia-te o link da videochamada.')
    expect(declined.text).toContain('https://site.example/#/marcar/exemplo')
    expect(noAddress.text).toContain('na página de marcações.')
    for (const e of [online, declined, noAddress]) expect(`${e.subject} ${e.text}`).not.toMatch(/\bapp\b/i)
    for (const e of [online, declined, noAddress]) expect(`${e.subject} ${e.text}`).not.toMatch(FORBIDDEN)
  })

  it('escapes the place in the html', () => {
    const email = decisionEmail('confirmed', '2026-12-12T10:00:00.000Z', { kind: 'in_person', name: 'A & B <Sala>', address: null })
    expect(email.html).toContain('A &amp; B &lt;Sala&gt;')
  })
})

describe('the email of a waiting-list offer (INU-97)', () => {
  it('says the day and the time only, without health data or links', () => {
    const email = offerEmail('2026-12-18T10:00:00.000Z')
    expect(email.subject).toBe('Abriu uma vaga mais cedo')
    expect(email.text).toContain('Abriu uma vaga mais cedo: 18 de dezembro às 10h.')
    expect(email.text).toContain('A tua nutricionista confirma o pedido.')
    expect(`${email.subject} ${email.text}`).not.toMatch(FORBIDDEN)
    expect(email.html).not.toMatch(/https?:/)
  })

  it('reads only the id of the row', () => {
    expect(readOffer({ waitlistId: ID, email: 'outra@exemplo.pt' })).toBe(ID)
    expect(readOffer({ waitlistId: 'x' })).toBeNull()
    expect(readOffer(null)).toBeNull()
  })

  it('accepts only the secret that is set', () => {
    expect(sameSecret('inventado', 'inventado')).toBe(true)
    expect(sameSecret('inventadO', 'inventado')).toBe(false)
    expect(sameSecret('invent', 'inventado')).toBe(false)
    expect(sameSecret(null, 'inventado')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
    expect(sameSecret('x', undefined)).toBe(false)
  })
})
