// INU-96: the professional approves or declines a patient's request from the app, and the patient gets an email
// through Brevo (EU) with the day, the time and the location only. The app shows its own notice from the row
// (patient_seen_at is cleared by the database when the status changes).
//
// Called by the website with { appointmentId, decision, message? } only. The appointment is updated and the patient
// and location are read with the caller's own session, so the access rules and the appointment rules decide: only
// her own professional, with the second step, and only a request still waiting. The decision is kept even when the
// email cannot be sent: the answer says whether it left. Secrets set in Supabase, never in the repository:
// BREVO_API_KEY, AGENDA_EMAIL_FROM (or CONSENT_EMAIL_FROM), AGENDA_EMAIL_FROM_NAME (optional). Runs in the EU: the
// website calls it with region eu-west-1.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { decisionEmail, readDecision, type DecisionAnswer } from '../_shared/appointments.ts'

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

  // Only a request from the app that is still waiting. Public requests (INU-98) need a patient first.
  const { data: row, error } = await asCaller
    .from('appointments')
    .update({ status: request.decision, message: request.message })
    .eq('id', request.appointmentId)
    .eq('status', 'requested')
    .eq('origin', 'app')
    .select('patient_id, location_id, starts_at')
    .maybeSingle()
  if (error) {
    console.error('decide appointment failed', error.code)
    const denied = error.code === '42501' || error.code === 'PGRST301'
    return reply({ ok: false, status: denied ? 403 : 502, code: denied ? 'not_allowed' : 'failed' })
  }
  if (!row) return reply({ ok: false, status: 409, code: 'not_requested' })

  const brevoKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('AGENDA_EMAIL_FROM') ?? Deno.env.get('CONSENT_EMAIL_FROM')
  if (!brevoKey || !from) {
    console.error('decision email not configured')
    return reply({ ok: true, emailSent: false })
  }

  const [{ data: patient }, { data: location }] = await Promise.all([
    asCaller.from('patients').select('email').eq('id', row.patient_id).maybeSingle(),
    asCaller.from('locations').select('kind, name, address').eq('id', row.location_id).maybeSingle(),
  ])
  if (!patient?.email) return reply({ ok: true, emailSent: false })

  const email = decisionEmail(request.decision, row.starts_at, location ?? null)
  const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: Deno.env.get('AGENDA_EMAIL_FROM_NAME') ?? undefined },
      to: [{ email: patient.email }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
    }),
  }).catch(() => null)
  if (!sent?.ok) console.error('decision email failed', sent?.status)
  return reply({ ok: true, emailSent: !!sent?.ok })
})
