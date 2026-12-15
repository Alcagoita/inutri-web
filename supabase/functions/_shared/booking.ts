// INU-98: rules of the public booking page, shared by the website (Vitest) and the public-booking Edge Function (Deno).
// docs/modelo-de-dados.md in inutri, "Public requests": the page never reads tables; it shows times only, never names,
// contacts or the meeting link. Nothing here carries health data.
import { whenLabel } from './appointments.ts'
import { isToken } from './consent.ts'

export const NAME_MAX = 120
export const EMAIL_MAX = 254
export const NOTE_MAX = 500

/** How long the confirmation link works (the database sets the same time when it stores the request). */
export const CONFIRM_HOURS = 24

export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export interface BookingContact {
  name: string
  email: string
  phone: string
  note: string
}

export type ContactErrors = Partial<Record<keyof BookingContact, string>>

/** Digits with the usual separators, 9 to 15 digits. */
export function isPhone(text: string): boolean {
  if (!/^\+?[\d\s().-]+$/.test(text)) return false
  const digits = text.replace(/\D/g, '').length
  return digits >= 9 && digits <= 15
}

/** Checks the contacts, on the page and again on the server. */
export function validateContact(form: BookingContact): { contact: BookingContact } | { errors: ContactErrors } {
  const contact = { name: form.name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim(), note: form.note.trim() }
  const errors: ContactErrors = {}
  if (!contact.name || contact.name.length > NAME_MAX) errors.name = 'Escreve o teu nome.'
  if (!EMAIL.test(contact.email) || contact.email.length > EMAIL_MAX) errors.email = 'Escreve um email válido.'
  if (!isPhone(contact.phone)) errors.phone = 'Escreve um número de telefone válido.'
  if (contact.note.length > NOTE_MAX) errors.note = `A nota pode ter até ${NOTE_MAX} caracteres.`
  return Object.keys(errors).length ? { errors } : { contact }
}

export interface BookingRequest extends BookingContact {
  slug: string
  consultTypeId: string
  locationId: string
  startsAt: string
  privacyVersion: string
}

export type BookingCall =
  | { action: 'page'; slug: string }
  | { action: 'confirm'; token: string }
  | { action: 'request'; request: BookingRequest }

const isSlug = (v: unknown): v is string => typeof v === 'string' && v.length <= 80 && SLUG.test(v)
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

/** Reads a call from the public page. Anything that is not exactly what the page sends is refused. */
export function readBookingCall(body: unknown, privacyVersion: string): BookingCall | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as Record<string, unknown>
  if (b.action === 'page') return isSlug(b.slug) ? { action: 'page', slug: b.slug } : null
  if (b.action === 'confirm') return isToken(b.token) ? { action: 'confirm', token: b.token } : null
  if (b.action !== 'request') return null
  const { slug, consultTypeId, locationId, startsAt, name, email, phone, note } = b
  if (!isSlug(slug) || !isId(consultTypeId) || !isId(locationId)) return null
  if (typeof startsAt !== 'string' || Number.isNaN(Date.parse(startsAt))) return null
  // She accepted the policy she was shown: only the current text counts.
  if (b.privacyVersion !== privacyVersion) return null
  if (typeof name !== 'string' || typeof email !== 'string' || typeof phone !== 'string' || typeof note !== 'string') return null
  const checked = validateContact({ name, email, phone, note })
  if ('errors' in checked) return null
  return {
    action: 'request',
    request: { ...checked.contact, slug, consultTypeId, locationId, startsAt: new Date(startsAt).toISOString(), privacyVersion },
  }
}

export type BookingRefusal = 'bad_request' | 'no_page' | 'too_many' | 'taken' | 'not_configured' | 'send_failed' | 'failed'

/** The refusal of request_public_booking, from the database's error code. */
export function refusalFor(code: string | undefined): { status: number; code: BookingRefusal } {
  if (code === 'PT404') return { status: 404, code: 'no_page' }
  if (code === 'PT409') return { status: 409, code: 'taken' }
  if (code === 'PT429') return { status: 429, code: 'too_many' }
  return { status: 502, code: 'failed' }
}

/**
 * The state of a confirmation link. `invalid` covers unknown and expired links (expired requests are deleted);
 * `taken` is a good link whose time was booked by someone else in the meantime.
 */
export type ConfirmState = 'confirmed' | 'already' | 'taken' | 'invalid'

/** The state when confirm_public_booking answered no, from the request found by its token's hash. */
export function refusedState(request: { email_confirmed_at: string | null; expires_at: string } | null, now: Date): ConfirmState {
  if (!request) return 'invalid'
  if (request.email_confirmed_at) return 'already'
  return Date.parse(request.expires_at) <= now.getTime() ? 'invalid' : 'taken'
}

/** The sender's network address, for the rate limit only: Cloudflare's own header first, since a caller cannot set it. */
export function senderAddress(headers: { get(name: string): string | null }): string | null {
  return headers.get('cf-connecting-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0].trim() || null
}

/** The public page's address. */
export function bookingLink(siteUrl: string, slug: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/#/marcar/${slug}`
}

/** The confirmation address: the token goes after the #, so it never reaches a server's logs. */
export function confirmLink(siteUrl: string, slug: string, token: string): string {
  return `${bookingLink(siteUrl, slug)}/confirmar/${token}`
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The email that asks to confirm: the day, the time and the link. Nothing typed on the page goes in it. */
export function confirmEmail(startsAt: string, link: string): { subject: string; text: string; html: string } {
  const lines = [
    `Recebemos o teu pedido de consulta para ${whenLabel(startsAt)}.`,
    `Falta só um passo: confirma o teu email no link. O link é válido durante ${CONFIRM_HOURS} horas.`,
  ]
  const after = [
    'Depois, a nutricionista vê o teu pedido e recebes a resposta por email. A hora só fica guardada quando confirmares.',
    'Se não foste tu que pediste, ignora este email.',
  ]
  return {
    subject: 'Confirma o teu pedido de consulta',
    text: [...lines, link, ...after].join('\n\n'),
    html: [
      ...lines.map((l) => `<p>${escape(l)}</p>`),
      `<p><a href="${escape(link)}" style="display:inline-block;padding:12px 20px;background:#1F5135;color:#FBF6EE;border-radius:10px;text-decoration:none;font-weight:600">Confirmar o meu pedido</a></p>`,
      `<p style="font-size:13px;color:#5e574f">Se o botão não abrir, copia este endereço: ${escape(link)}</p>`,
      ...after.map((l) => `<p>${escape(l)}</p>`),
    ].join('\n'),
  }
}
