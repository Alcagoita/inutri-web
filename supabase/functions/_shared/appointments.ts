// INU-96, INU-97: rules of the decide-appointment and waitlist-offer-email Edge Functions, shared by the website (Vitest) and Deno. No imports.
// docs/modelo-de-dados.md in inutri, "Agenda": notices carry the day, the time and the location, never health data,
// never the professional's message (which only the app shows).

export type Decision = 'confirmed' | 'declined'

export type DecisionRefusal =
  | 'not_signed_in'
  | 'bad_request'
  | 'not_allowed'
  | 'not_requested'
  | 'needs_patient'
  | 'email_taken'
  | 'failed'

export type DecisionAnswer = { ok: true; emailSent: boolean } | { ok: false; status: number; code: DecisionRefusal }

/** The longest message she can leave with a refusal. */
export const MESSAGE_MAX = 500

export interface DecisionRequest {
  appointmentId: string
  decision: Decision
  /** Only with a refusal; shown only in the app. */
  message: string | null
  /** Only when approving a public request (INU-98): a new patient, or the id of one of hers. */
  patient: string | null
}

/** The `patient` of a public request approved by creating her record. */
export const NEW_PATIENT = 'new'

/** Reads the request body: the appointment's id, the decision and, for a refusal, an optional message;
 * for a public request, the patient. */
export function readDecision(body: unknown): DecisionRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const { appointmentId, decision, message, patient } = body as Record<string, unknown>
  if (typeof appointmentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(appointmentId)) return null
  if (decision !== 'confirmed' && decision !== 'declined') return null
  if (message !== undefined && message !== null && typeof message !== 'string') return null
  if (patient !== undefined && patient !== null && patient !== NEW_PATIENT)
    if (typeof patient !== 'string' || !/^[0-9a-f-]{36}$/i.test(patient)) return null
  const text = typeof message === 'string' ? message.trim() : ''
  if (text.length > MESSAGE_MAX) return null
  return {
    appointmentId,
    decision,
    message: decision === 'declined' && text ? text : null,
    patient: decision === 'confirmed' && typeof patient === 'string' ? patient : null,
  }
}

export interface NoticeLocation {
  kind: 'in_person' | 'online'
  name: string
  address: string | null
}

const PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Lisbon',
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "12 de dezembro às 10h" or "12 de dezembro às 10h30", in Lisbon time. */
export function whenLabel(startsAt: string): string {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(startsAt)).map((x) => [x.type, x.value]))
  const hour = String(Number(p.hour))
  return `${Number(p.day)} de ${MONTHS[Number(p.month) - 1]} às ${hour}h${p.minute === '00' ? '' : p.minute}`
}

/** The Lisbon date (YYYY-MM-DD) of an instant. */
export function lisbonDate(at: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(at))
}

/**
 * Where: the office's name and address, or "Online". The link of the room never goes in an email: it is in the app, and
 * someone without the app (INU-98) gets it from the professional.
 */
export function whereLabel(location: NoticeLocation | null, hasApp = true): string | null {
  if (!location) return null
  if (location.kind === 'online')
    return hasApp ? 'Online. O link da videochamada está na app.' : 'Online. A nutricionista envia-te o link da videochamada.'
  return location.address ? `${location.name}, ${location.address}` : location.name
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The patient's email after a decision: the day, the time and the location only. Warm, no names, no message.
 * `publicPage` is set for a request from the public page (INU-98), by someone without the app: its address, or null.
 */
export function decisionEmail(
  decision: Decision,
  startsAt: string,
  location: NoticeLocation | null,
  publicPage?: string | null,
): { subject: string; text: string; html: string } {
  const when = whenLabel(startsAt)
  const hasApp = publicPage === undefined
  const where = whereLabel(location, hasApp)
  const another = hasApp
    ? 'Abre a app para veres a resposta e escolheres outra hora.'
    : `Podes escolher outra hora na página de marcações${publicPage ? `: ${publicPage}` : '.'}`
  const lines =
    decision === 'confirmed'
      ? [`A tua consulta de ${when} foi confirmada.`, ...(where ? [`Local: ${where}`] : []), 'Até breve!']
      : [
          `Não foi possível confirmar o teu pedido de consulta de ${when}.`,
          another,
        ]
  const subject = decision === 'confirmed' ? 'A tua consulta foi confirmada' : 'O teu pedido de consulta'
  return {
    subject,
    text: lines.join('\n\n'),
    html: lines.map((l) => `<p>${escape(l)}</p>`).join('\n'),
  }
}

// ---------------------------------------------------------------------------
// INU-97: the email when a time is offered to someone on the waiting list (waitlist-offer-email Edge Function)
// ---------------------------------------------------------------------------

/** Reads the call from the database: only the id of the waiting-list row. */
export function readOffer(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const { waitlistId } = body as Record<string, unknown>
  return typeof waitlistId === 'string' && /^[0-9a-f-]{36}$/i.test(waitlistId) ? waitlistId : null
}

/** Whether the caller knows the shared secret. Never true without a secret set. Takes the same time for any guess. */
export function sameSecret(given: string | null, expected: string | undefined): boolean {
  if (!expected || !given || given.length !== expected.length) return false
  let different = 0
  for (let i = 0; i < expected.length; i++) different |= given.charCodeAt(i) ^ expected.charCodeAt(i)
  return different === 0
}

/** The email of an offer: the day and the time only. The app shows the rest, and where she asks for it. */
export function offerEmail(startsAt: string): { subject: string; text: string; html: string } {
  const lines = [
    `Abriu uma vaga mais cedo: ${whenLabel(startsAt)}.`,
    'Se te der jeito, abre a app e pede esta hora. A tua nutricionista confirma o pedido.',
    'A vaga fica para quem a pedir primeiro.',
  ]
  return { subject: 'Abriu uma vaga mais cedo', text: lines.join('\n\n'), html: lines.map((l) => `<p>${escape(l)}</p>`).join('\n') }
}
