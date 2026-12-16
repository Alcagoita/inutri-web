// Consent on the website (INU-59): pure rules, so they can be tested without a server. Made-up data only in tests.
// Decided in INU-56: the patient gives consent in the app or by email; manual only for a patient without an email.
// The warning never blocks the professional's work.
import { checkFile as checkClinicalFile, extension } from '../clinical/model'
import { daysBetween, shortDate } from '../patients/model'
import { CONSENT_TEXT, type LinkState, type RequestRefusal } from '../../../supabase/functions/_shared/consent'

export { CONSENT_TEXT }

export interface Consent {
  id: string
  method: 'app' | 'email' | 'manual'
  recorded_by: 'patient' | 'professional'
  text_version: string
  accepted_at: string
}

export interface ConsentRequest {
  id: string
  sent_at: string
  expires_at: string
  used_at: string | null
}

export type ConsentStatus =
  | { kind: 'recorded'; label: 'Consentimento recebido'; detail: string; consent: Consent }
  | { kind: 'requested'; label: 'Pedido enviado'; detail: string }
  | { kind: 'missing'; label: 'Consentimento por registar'; detail: string | null }

const HOW: Record<Consent['method'], string> = { app: 'na app', email: 'por email', manual: 'registo manual' }

function lisbonDay(at: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date(at))
}

const day = (at: string, today: string) => {
  const d = lisbonDay(at)
  return shortDate(d, d.slice(0, 4) !== today.slice(0, 4))
}

/**
 * "Consentimento recebido" (the latest consent, any method), else "Pedido enviado" (a request still open),
 * else "Consentimento por registar", saying when an earlier request expired.
 */
export function consentStatus(consents: Consent[], requests: ConsentRequest[], now: Date, today: string): ConsentStatus {
  const latest = [...consents].sort((a, b) => b.accepted_at.localeCompare(a.accepted_at))[0]
  if (latest)
    return {
      kind: 'recorded',
      label: 'Consentimento recebido',
      detail: `${HOW[latest.method]} a ${day(latest.accepted_at, today)} · versão ${latest.text_version}`,
      consent: latest,
    }
  const open = requests
    .filter((r) => !r.used_at && Date.parse(r.expires_at) > now.getTime())
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0]
  if (open)
    return {
      kind: 'requested',
      label: 'Pedido enviado',
      detail: `por email a ${day(open.sent_at, today)} · o link é válido até ${day(open.expires_at, today)}`,
    }
  const expired = [...requests].sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0]
  return {
    kind: 'missing',
    label: 'Consentimento por registar',
    detail: expired ? `O pedido de ${day(expired.sent_at, today)} expirou sem resposta.` : null,
  }
}

/** With an email, consent is asked by email; without one, it is recorded by hand. Never both. */
export function consentAction(patient: { email: string | null }): 'email' | 'manual' {
  return patient.email?.trim() ? 'email' : 'manual'
}

// ---------------------------------------------------------------------------
// Manual consent (only without an email)
// ---------------------------------------------------------------------------

export interface ManualForm {
  accepted_on: string
  text_version: string
  file: File | null
}

export function emptyManual(today: string): ManualForm {
  return { accepted_on: today, text_version: CONSENT_TEXT.version, file: null }
}

export function validateManual(form: ManualForm, today: string): Partial<Record<keyof ManualForm, string>> {
  const errors: Partial<Record<keyof ManualForm, string>> = {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.accepted_on)) errors.accepted_on = 'Escreva a data em que recebeu o consentimento.'
  else if (daysBetween(today, form.accepted_on) > 0) errors.accepted_on = 'A data não pode ser depois de hoje.'
  if (!form.text_version.trim()) errors.text_version = 'Escreva a versão do texto que a paciente assinou.'
  if (form.file) {
    const problem = checkClinicalFile(form.file)
    if (problem) errors.file = problem
  }
  return errors
}

/** The signed document, in the patient's folder of the private bucket "clinical" (never sent to the app). */
export function consentDocumentPath(patientId: string, id: string, fileName: string): string {
  return `${patientId}/consentimento-${id}.${extension(fileName) || 'pdf'}`
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

const REQUEST_MESSAGE: Record<RequestRefusal, string> = {
  not_signed_in: 'A sessão terminou. Entre de novo.',
  bad_request: 'Não foi possível pedir o consentimento. Tente outra vez.',
  not_found: 'Não encontrámos esta paciente entre as suas.',
  no_email: 'Esta paciente não tem email. Registe o consentimento manual.',
  already_consented: 'O consentimento desta paciente já está registado.',
  send_failed: 'O email não foi enviado. Tente outra vez daqui a pouco.',
  not_configured: 'O envio de emails ainda não está configurado no servidor.',
}

export function requestMessage(code: string | undefined): string {
  return REQUEST_MESSAGE[code as RequestRefusal] ?? REQUEST_MESSAGE.bad_request
}

/** What the acceptance page says. It never says whose link it is. */
export const LINK_MESSAGE: Record<Exclude<LinkState, 'ready'>, { title: string; text: string }> = {
  accepted: { title: 'Consentimento registado', text: 'A tua resposta ficou guardada. Já podes fechar esta página.' },
  used: { title: 'Este link já foi usado', text: 'O consentimento já está registado. Não precisas de fazer mais nada.' },
  expired: { title: 'Este link expirou', text: 'Pede um novo link à tua nutricionista.' },
  invalid: {
    title: 'Este link não é válido',
    text: 'Confirma que abriste o link completo do email. Se não funcionar, pede um novo à tua nutricionista.',
  },
}

/** "#/consentimento/<token>" → the token; null for any other address. */
export function readConsentRoute(hash: string): string | null {
  const m = /^#\/consentimento\/([^/?#]*)$/.exec(hash)
  return m ? m[1] : null
}
