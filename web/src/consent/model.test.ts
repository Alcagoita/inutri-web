import { consentEmail } from '../../../supabase/functions/_shared/consent'
import { PRIVACY_POLICY } from '../privacy/policy'
import {
  CONSENT_TEXT,
  consentAction,
  consentDocumentPath,
  consentStatus,
  LINK_MESSAGE,
  readConsentRoute,
  requestMessage,
  validateManual,
  type Consent,
} from './model'

// Made-up data only.
const now = new Date('2026-12-04T10:00:00Z')
const today = '2026-12-04'
const consent = (over: Partial<Consent>): Consent => ({
  id: 'c1',
  method: 'email',
  recorded_by: 'patient',
  text_version: 'v1',
  accepted_at: '2026-12-03T18:00:00Z',
  ...over,
})

describe('consentStatus', () => {
  it('without anything: "Consentimento por registar"', () => {
    expect(consentStatus([], [], now, today)).toEqual({ kind: 'missing', label: 'Consentimento por registar', detail: null })
  })

  it('a request still open: "Pedido enviado"', () => {
    const s = consentStatus([], [{ id: 'r1', sent_at: '2026-12-02T10:00:00Z', expires_at: '2026-12-16T10:00:00Z', used_at: null }], now, today)
    expect(s).toEqual({ kind: 'requested', label: 'Pedido enviado', detail: 'por email a 2 dez · o link é válido até 16 dez' })
  })

  it('an expired request: back to "por registar", saying it expired', () => {
    const s = consentStatus([], [{ id: 'r1', sent_at: '2026-11-10T10:00:00Z', expires_at: '2026-11-24T10:00:00Z', used_at: null }], now, today)
    expect(s).toMatchObject({ kind: 'missing', detail: 'O pedido de 10 nov expirou sem resposta.' })
  })

  it('a consent of any method: "Consentimento recebido", the latest one', () => {
    const s = consentStatus(
      [consent({}), consent({ id: 'c2', method: 'app', accepted_at: '2026-12-04T08:00:00Z' })],
      [{ id: 'r1', sent_at: '2026-12-02T10:00:00Z', expires_at: '2026-12-16T10:00:00Z', used_at: '2026-12-03T18:00:00Z' }],
      now,
      today,
    )
    expect(s).toMatchObject({ kind: 'recorded', label: 'Consentimento recebido', detail: 'na app a 4 dez · versão v1' })
    expect(consentStatus([consent({ method: 'manual', accepted_at: '2025-06-01T12:00:00Z' })], [], now, today)).toMatchObject({
      detail: 'registo manual a 1 jun 2025 · versão v1',
    })
  })
})

describe('which way', () => {
  it('with an email by email; without one by hand', () => {
    expect(consentAction({ email: 'eva.l@exemplo.pt' })).toBe('email')
    expect(consentAction({ email: null })).toBe('manual')
    expect(consentAction({ email: ' ' })).toBe('manual')
  })
})

describe('manual consent', () => {
  const pdf = { name: 'consentimento.pdf', type: 'application/pdf', size: 1000 } as File
  it('needs the date (not after today) and the text version; the document is optional', () => {
    expect(validateManual({ accepted_on: '2026-12-04', text_version: 'v1', file: null }, today)).toEqual({})
    expect(validateManual({ accepted_on: '2026-12-04', text_version: 'v1', file: pdf }, today)).toEqual({})
    expect(validateManual({ accepted_on: '', text_version: ' ', file: null }, today)).toEqual({
      accepted_on: 'Escreva a data em que recebeu o consentimento.',
      text_version: 'Escreva a versão do texto que a paciente assinou.',
    })
    expect(validateManual({ accepted_on: '2026-12-05', text_version: 'v1', file: null }, today).accepted_on).toBe('A data não pode ser depois de hoje.')
    expect(validateManual({ accepted_on: today, text_version: 'v1', file: { ...pdf, name: 'a.docx', type: 'x' } as File }, today).file).toBe(
      'Só PDF ou imagens (PNG, JPG).',
    )
  })

  it('keeps the signed document in the patient’s folder of the private bucket', () => {
    expect(consentDocumentPath('p1', 'c9', 'Assinado.JPG')).toBe('p1/consentimento-c9.jpg')
  })
})

describe('messages and route', () => {
  it('explains each refusal', () => {
    expect(requestMessage('no_email')).toBe('Esta paciente não tem email. Registe o consentimento manual.')
    expect(requestMessage('whatever')).toBe('Não foi possível pedir o consentimento. Tente outra vez.')
  })
  it('reads the consent page address', () => {
    expect(readConsentRoute('#/consentimento/abc_DEF-1')).toBe('abc_DEF-1')
    expect(readConsentRoute('#/consentimento/')).toBe('')
    expect(readConsentRoute('#/pacientes')).toBeNull()
  })
})

// INU-117 (decided in INU-115): everything the patient reads calls her "tu", never "você".
describe('the patient is addressed as "tu"', () => {
  const FORMAL = /\b(sua|seu|suas|seus|si|você|pode|peça|abra|carregue|copie|confirme|fale|precisa)\b/i
  it('in the consent text, its email and the acceptance page', () => {
    const email = consentEmail('https://exemplo.pages.dev/#/consentimento/x', new Date('2026-12-18T10:00:00Z'))
    const texts = [...CONSENT_TEXT.paragraphs, email.text, ...Object.values(LINK_MESSAGE).flatMap((m) => [m.title, m.text])]
    for (const t of texts) expect(t).not.toMatch(FORMAL)
    expect(email.text).toContain('A tua nutricionista pede o teu consentimento')
  })
  it('in the privacy policy', () => {
    for (const s of PRIVACY_POLICY.sections) expect(`${s.title} ${s.text}`).not.toMatch(FORMAL)
  })
  it('changed the text version with the text', () => {
    expect(CONSENT_TEXT.version).toBe('provisorio-2026-12b')
  })
})
