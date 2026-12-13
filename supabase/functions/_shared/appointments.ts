// INU-96, INU-97: rules of the decide-appointment and waitlist-offer-email Edge Functions, shared by the website (Vitest) and Deno. No imports.
// docs/modelo-de-dados.md in inutri, "Agenda": notices carry the day, the time and the location, never health data,
// never the professional's message (which only the app shows).

export type Decision = 'confirmed' | 'declined'

export type DecisionRefusal = 'not_signed_in' | 'bad_request' | 'not_allowed' | 'not_requested' | 'failed'

export type DecisionAnswer = { ok: true; emailSent: boolean } | { ok: false; status: number; code: DecisionRefusal }

/** The longest message she can leave with a refusal. */
export const MESSAGE_MAX = 500

export interface DecisionRequest {
  appointmentId: string
  decision: Decision
  /** Only with a refusal; shown only in the app. */
  message: string | null
}

/** Reads the request body: the appointment's id, the decision and, for a refusal, an optional message. */
export function readDecision(body: unknown): DecisionRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const { appointmentId, decision, message } = body as Record<string, unknown>
  if (typeof appointmentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(appointmentId)) return null
  if (decision !== 'confirmed' && decision !== 'declined') return null
  if (message !== undefined && message !== null && typeof message !== 'string') return null
  const text = typeof message === 'string' ? message.trim() : ''
  if (text.length > MESSAGE_MAX) return null
  return { appointmentId, decision, message: decision === 'declined' && text ? text : null }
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

/** Where: the office's name and address, or "Online" (the link of the room is only in the app). */
export function whereLabel(location: NoticeLocation | null): string | null {
  if (!location) return null
  if (location.kind === 'online') return 'Online. O link da videochamada está na app.'
  return location.address ? `${location.name}, ${location.address}` : location.name
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The patient's email after a decision: the day, the time and the location only. Warm, no names, no message. */
export function decisionEmail(
  decision: Decision,
  startsAt: string,
  location: NoticeLocation | null,
): { subject: string; text: string; html: string } {
  const when = whenLabel(startsAt)
  const where = whereLabel(location)
  const lines =
    decision === 'confirmed'
      ? [`A tua consulta de ${when} foi confirmada.`, ...(where ? [`Local: ${where}`] : []), 'Até breve!']
      : [
          `Não foi possível confirmar o teu pedido de consulta de ${when}.`,
          'Abre a app para veres a resposta e escolheres outra hora.',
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
