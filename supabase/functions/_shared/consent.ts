// INU-59: consent rules shared by the website (Vitest) and the Edge Functions (Deno). No imports.
// docs/decisoes.md in inutri, "consentimento na app ou por email; manual só sem email" (INU-56).

/**
 * The consent text: one place for the website, the email and the acceptance page.
 * PROVISIONAL: example text until the lawyer's final text arrives (INU-56, point 6). Change the version with the text.
 */
export const CONSENT_TEXT = {
  version: 'provisorio-2026-12b',
  provisional: true,
  title: 'Consentimento para o tratamento de dados de saúde',
  paragraphs: [
    'Texto provisório, de exemplo. O texto final será revisto por um jurista antes de ser usado com pacientes.',
    'Para acompanhar o teu plano alimentar, a tua nutricionista guarda dados sobre ti: o teu nome e contacto, as medições feitas nas consultas, o plano alimentar e as notas das consultas.',
    'Estes dados são dados de saúde. São guardados em servidores na União Europeia e só a tua nutricionista tem acesso a eles.',
    'Podes pedir a qualquer momento para ver, corrigir ou apagar os teus dados, ou retirar este consentimento, falando com a tua nutricionista.',
  ],
} as const

/** How long a consent link works. */
export const REQUEST_DAYS = 14

export type RequestRefusal =
  | 'not_signed_in'
  | 'bad_request'
  | 'not_found'
  | 'no_email'
  | 'already_consented'
  | 'send_failed'
  | 'not_configured'

export type RequestAnswer = { ok: true; expiresAt: string } | { ok: false; status: number; code: RequestRefusal }

/** Reads the request body: only a patient id, never names, emails or health data. */
export function readPatientId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const id = (body as { patientId?: unknown }).patientId
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null
}

/**
 * Whether the consent can be asked by email. `patient` is what the caller reads with her own session (only her own
 * patients, with the second step). Without an email, consent is recorded by hand instead.
 */
export function canRequest(patient: { email: string | null } | null, hasConsent: boolean): RequestAnswer | null {
  if (!patient) return { ok: false, status: 404, code: 'not_found' }
  if (!patient.email?.trim()) return { ok: false, status: 409, code: 'no_email' }
  if (hasConsent) return { ok: false, status: 409, code: 'already_consented' }
  return null
}

/** The link's token: 32 random bytes as base64url (43 characters). Only its hash is stored. */
export function tokenFromBytes(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

/** The acceptance page's address: the token goes after the #, so it never reaches a server's logs. */
export function consentLink(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/#/consentimento/${token}`
}

export function expiresAt(now: Date): Date {
  return new Date(now.getTime() + REQUEST_DAYS * 86_400_000)
}

const LONG = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Lisbon' })

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The email: the text and the link. No name and no health data (INU-56). */
export function consentEmail(link: string, expires: Date): { subject: string; text: string; html: string } {
  const until = LONG.format(expires)
  const intro = 'A tua nutricionista pede o teu consentimento para guardar os dados do teu acompanhamento.'
  const action = `Para aceitar, abre o link e carrega em «Aceito». O link serve uma vez e é válido até ${until}.`
  const text = [intro, '', CONSENT_TEXT.title, ...CONSENT_TEXT.paragraphs, '', action, link].join('\n')
  const html = [
    `<p>${escape(intro)}</p>`,
    `<h2 style="font-size:17px;color:#1F5135">${escape(CONSENT_TEXT.title)}</h2>`,
    ...CONSENT_TEXT.paragraphs.map((p) => `<p>${escape(p)}</p>`),
    `<p>${escape(action)}</p>`,
    `<p><a href="${escape(link)}" style="display:inline-block;padding:12px 20px;background:#1F5135;color:#FBF6EE;border-radius:10px;text-decoration:none;font-weight:600">Ler e aceitar</a></p>`,
    `<p style="font-size:13px;color:#5e574f">Se o botão não abrir, copia este endereço: ${escape(link)}</p>`,
  ].join('\n')
  return { subject: 'Pedido de consentimento', text, html }
}

// ---------------------------------------------------------------------------
// The acceptance page (no login)
// ---------------------------------------------------------------------------

export type LinkState = 'ready' | 'accepted' | 'used' | 'expired' | 'invalid'

export function readLinkBody(body: unknown): { token: string; action: 'check' | 'accept' } | null {
  if (typeof body !== 'object' || body === null) return null
  const { token, action } = body as { token?: unknown; action?: unknown }
  if (!isToken(token) || (action !== 'check' && action !== 'accept')) return null
  return { token, action }
}

/** The state of a request found by its token's hash; says nothing about whose it is. */
export function linkState(request: { used_at: string | null; expires_at: string } | null, now: Date): LinkState {
  if (!request) return 'invalid'
  if (request.used_at) return 'used'
  if (Date.parse(request.expires_at) <= now.getTime()) return 'expired'
  return 'ready'
}
