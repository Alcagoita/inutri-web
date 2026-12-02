// INU-7: rules of the invite, kept free of imports so the website's unit tests (Vitest) and the
// Edge Function (Deno) share them.

export type InviteAnswer = { ok: true } | { ok: false; status: number; code: InviteRefusal }

export type InviteRefusal =
  | 'not_signed_in'
  | 'bad_request'
  | 'not_found'
  | 'already_active'
  | 'deactivated'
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
 * rules only show a patient to her own professional, with the login's second step done.
 */
export function canInvite(patient: { status: string } | null): InviteAnswer {
  if (!patient) return { ok: false, status: 404, code: 'not_found' }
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
