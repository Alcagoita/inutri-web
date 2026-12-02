// INU-7: rules of the invite, kept free of imports so the website's unit tests (Vitest) and the
// Edge Function (Deno) share them.

export type InviteAnswer = { ok: true } | { ok: false; status: number; code: InviteRefusal }

export type InviteRefusal =
  | 'not_signed_in'
  | 'bad_request'
  | 'not_found'
  | 'already_active'
  | 'deactivated'
  | 'no_email'
  | 'email_has_account'
  | 'too_many_emails'
  | 'send_failed'

/** Reads the request body: only a patient id, never names, emails or health data. */
export function readPatientId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const id = (body as { patientId?: unknown }).patientId
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null
}

/**
 * Whether the invite can go. `patient` is what the caller can read with her own session: the access
 * rules only show a patient to her own professional, with the login's second step done. A patient
 * without the app (`no_app`) or already invited can be invited, if she has an email (INU-50).
 */
export function canInvite(patient: { status: string; email: string | null } | null): InviteAnswer {
  if (!patient) return { ok: false, status: 404, code: 'not_found' }
  if (!patient.email) return { ok: false, status: 409, code: 'no_email' }
  if (patient.status === 'active') return { ok: false, status: 409, code: 'already_active' }
  if (patient.status === 'deactivated') return { ok: false, status: 409, code: 'deactivated' }
  return { ok: true }
}

/** Turns a Supabase Auth error from the invite into a refusal for the website. */
export function inviteFailure(authErrorCode: string | undefined): InviteAnswer {
  if (authErrorCode === 'email_exists' || authErrorCode === 'user_already_exists')
    return { ok: false, status: 409, code: 'email_has_account' }
  if (authErrorCode === 'over_email_send_rate_limit' || authErrorCode === 'over_request_rate_limit')
    return { ok: false, status: 429, code: 'too_many_emails' }
  return { ok: false, status: 502, code: 'send_failed' }
}
