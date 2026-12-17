// INU-96: the professional approves or declines a patient's request from the app, and the patient gets an email
// through Brevo (EU) with the day, the time and the location only. The app shows its own notice from the row
// (patient_seen_at is cleared by the database when the status changes).
//
// INU-98: a request from the public page has no patient yet. Approving it creates her record (`no_app`) or links one of
// the professional's patients (`patient`), and the answer goes to the email confirmed on the public page.
//
// Called by the website with { appointmentId, decision, message?, patient? } only. The appointment is updated and the patient
// and location are read with the caller's own session, so the access rules and the appointment rules decide: only
// her own professional, with the second step, and only a request still waiting. The decision is kept even when the
// email cannot be sent: the answer says whether it left. Secrets set in Supabase, never in the repository:
// BREVO_API_KEY, AGENDA_EMAIL_FROM (or CONSENT_EMAIL_FROM), SITE_URL (the public page's address in a refusal).
// The sender name is the app's name (_shared/app-name.ts). Runs in the EU: the website calls it with region eu-west-1.
import { APP_NAME } from '../_shared/app-name.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'
import { decisionEmail, lisbonDate, NEW_PATIENT, readDecision, type DecisionAnswer, type DecisionRequest } from '../_shared/appointments.ts'
import { bookingLink } from '../_shared/booking.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(answer: DecisionAnswer): Response {
  return new Response(JSON.stringify(answer), {
    status: answer.ok ? 200 : answer.status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

type Refused = Extract<DecisionAnswer, { ok: false }>
type DbError = { code?: string }

function refused(error: DbError, doing: string): Refused {
  console.error(doing, error.code)
  const denied = error.code === '42501' || error.code === 'PGRST301'
  return { ok: false, status: denied ? 403 : 502, code: denied ? 'not_allowed' : 'failed' }
}

interface Decided {
  location_id: string
  starts_at: string
  /** Where the answer goes; null when there is no email. */
  email: string | null
  /** Undefined for a patient with the app. */
  publicPage?: string | null
}

/** A request from the app: the patient is already known. */
async function decideApp(db: SupabaseClient, request: DecisionRequest): Promise<Decided | Refused> {
  const { data: row, error } = await db
    .from('appointments')
    .update({ status: request.decision, message: request.message })
    .eq('id', request.appointmentId)
    .eq('status', 'requested')
    .eq('origin', 'app')
    .select('patient_id, location_id, starts_at')
    .maybeSingle()
  if (error) return refused(error, 'decide appointment failed')
  if (!row) return { ok: false, status: 409, code: 'not_requested' }
  const { data: patient } = await db.from('patients').select('email').eq('id', row.patient_id).maybeSingle()
  return { location_id: row.location_id, starts_at: row.starts_at, email: patient?.email ?? null }
}

interface PublicRow {
  professional_id: string
  starts_at: string
  booking_request_id: string
}

/** A request from the public page: approving needs a patient, created here or chosen by the professional. */
async function decidePublic(db: SupabaseClient, request: DecisionRequest, row: PublicRow): Promise<Decided | Refused> {
  const approving = request.decision === 'confirmed'
  if (approving && !request.patient) return { ok: false, status: 400, code: 'needs_patient' }
  const { data: person, error: personError } = await db
    .from('booking_requests')
    .select('name, email, phone')
    .eq('id', row.booking_request_id)
    .maybeSingle()
  if (personError || !person) return refused(personError ?? {}, 'read booking request failed')

  let patientId = approving ? request.patient : null
  let created: string | null = null
  const undo = async () => {
    if (!created) return
    const { error } = await db.from('patients').delete().eq('id', created)
    if (error) console.error('undo new patient failed', error.code)
  }
  if (patientId === NEW_PATIENT) {
    // Without the app, like any patient she creates. Her first consult is this one: the feedback weeks count from it.
    const { data: patient, error } = await db
      .from('patients')
      .insert({
        professional_id: row.professional_id,
        name: person.name,
        email: person.email,
        first_consult_date: lisbonDate(row.starts_at),
      })
      .select('id')
      .single()
    if (error?.code === '23505') return { ok: false, status: 409, code: 'email_taken' }
    if (error) return refused(error, 'create patient failed')
    patientId = created = patient.id as string
    const { error: phoneError } = await db.from('clinical_records').insert({ patient_id: created, phone: person.phone })
    if (phoneError) {
      await undo()
      return refused(phoneError, 'save phone failed')
    }
  }

  const { data: decided, error } = await db
    .from('appointments')
    .update(approving ? { status: 'confirmed', patient_id: patientId } : { status: 'declined' })
    .eq('id', request.appointmentId)
    .eq('status', 'requested')
    .eq('origin', 'public')
    .select('location_id, starts_at')
    .maybeSingle()
  if (error || !decided) {
    await undo()
    return error ? refused(error, 'decide public request failed') : { ok: false, status: 409, code: 'not_requested' }
  }
  if (patientId) {
    // The appointment already has the patient: a failure here does not undo the decision.
    const { error: linkError } = await db.from('booking_requests').update({ patient_id: patientId }).eq('id', row.booking_request_id)
    if (linkError) console.error('link booking request failed', linkError.code)
  }

  const { data: professional } = await db.from('professionals').select('booking_slug').eq('id', row.professional_id).maybeSingle()
  const siteUrl = Deno.env.get('SITE_URL')
  return {
    ...decided,
    email: person.email,
    publicPage: siteUrl && professional?.booking_slug ? bookingLink(siteUrl, professional.booking_slug) : null,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply({ ok: false, status: 405, code: 'bad_request' })

  const authorization = req.headers.get('Authorization')
  if (!authorization) return reply({ ok: false, status: 401, code: 'not_signed_in' })
  const request = readDecision(await req.json().catch(() => null))
  if (!request) return reply({ ok: false, status: 400, code: 'bad_request' })

  const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  })

  // Only a request that is still waiting. Each path checks it again when it writes.
  const { data: row, error } = await asCaller
    .from('appointments')
    .select('origin, professional_id, starts_at, booking_request_id')
    .eq('id', request.appointmentId)
    .eq('status', 'requested')
    .maybeSingle()
  if (error) return reply(refused(error, 'read appointment failed'))
  if (!row) return reply({ ok: false, status: 409, code: 'not_requested' })
  const decided = await (row.origin === 'public' ? decidePublic(asCaller, request, row) : decideApp(asCaller, request))
  if ('ok' in decided) return reply(decided)

  const brevoKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('AGENDA_EMAIL_FROM') ?? Deno.env.get('CONSENT_EMAIL_FROM')
  if (!brevoKey || !from) {
    console.error('decision email not configured')
    return reply({ ok: true, emailSent: false })
  }

  if (!decided.email) return reply({ ok: true, emailSent: false })
  const { data: location } = await asCaller
    .from('locations')
    .select('kind, name, address')
    .eq('id', decided.location_id)
    .maybeSingle()

  const email = decisionEmail(request.decision, decided.starts_at, location ?? null, decided.publicPage)
  const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: APP_NAME },
      to: [{ email: decided.email }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
    }),
  }).catch(() => null)
  if (!sent?.ok) console.error('decision email failed', sent?.status)
  return reply({ ok: true, emailSent: !!sent?.ok })
})
