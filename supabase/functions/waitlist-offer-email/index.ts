// INU-97: emails a patient on the waiting list when a time is offered to her, through Brevo (EU), with the day and
// the time only. The app shows the offer from her own waiting-list row; this is only the notice.
//
// Called by the database (waitlist_queue_email, pg_net) with { waitlistId } each time an offer is made, whoever
// caused it: the website, another patient in the app, or the server. There is no session, so verify_jwt is off in
// config.jsonc and the call carries a shared secret instead. Secrets set in Supabase, never in the repository:
// WAITLIST_EMAIL_SECRET (the same value as waitlist_email_secret in the Vault), BREVO_API_KEY, AGENDA_EMAIL_FROM
// (or CONSENT_EMAIL_FROM). The sender name is the app's name (_shared/app-name.ts). Runs in the EU (x-region eu-west-1).
import { APP_NAME } from '../_shared/app-name.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { offerEmail, readOffer, sameSecret } from '../_shared/appointments.ts'

// The answer is kept by the database for a few hours: never anything about the patient.
function reply(status: number, emailSent = false): Response {
  return new Response(JSON.stringify({ emailSent }), { status, headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405)
  if (!sameSecret(req.headers.get('x-waitlist-secret'), Deno.env.get('WAITLIST_EMAIL_SECRET'))) return reply(401)
  const id = readOffer(await req.json().catch(() => null))
  if (!id) return reply(400)

  const brevoKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('AGENDA_EMAIL_FROM') ?? Deno.env.get('CONSENT_EMAIL_FROM')
  if (!brevoKey || !from) {
    console.error('waiting-list email not configured')
    return reply(503)
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data: entry, error } = await admin
    .from('waitlist')
    .select('patient_id, offered_starts_at')
    .eq('id', id)
    .eq('status', 'offered')
    .maybeSingle()
  if (error) {
    console.error('read offer failed', error.code)
    return reply(502)
  }
  // Already taken, let go or past: nothing to say.
  if (!entry?.offered_starts_at || Date.parse(entry.offered_starts_at) <= Date.now()) return reply(200)

  const { data: patient } = await admin.from('patients').select('email').eq('id', entry.patient_id).maybeSingle()
  if (!patient?.email) return reply(200)

  const email = offerEmail(entry.offered_starts_at)
  const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: APP_NAME },
      to: [{ email: patient.email }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
    }),
  }).catch(() => null)
  if (!sent?.ok) console.error('waiting-list email failed', sent?.status)
  return reply(sent?.ok ? 200 : 502, !!sent?.ok)
})
