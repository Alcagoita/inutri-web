// INU-98: the public booking page's server side. The page has no login (verify_jwt is off in config.jsonc), so it never
// reads a table: it asks this function for the consult types, sends a request and confirms the email. Free times come
// from public_free_slots, which the page calls directly.
//
// "request" stores the request (rate limit in the database: 3 a day per email, 10 per network address) and sends the
// confirmation email through Brevo (EU). Only "confirm", with the link's token, puts it on the agenda.
// Only hashes of the token and of the network address are stored. Secrets set in Supabase, never in the repository:
// BREVO_API_KEY, AGENDA_EMAIL_FROM (or CONSENT_EMAIL_FROM), SITE_URL.
// The sender name is the app's name (_shared/app-name.ts).
// Runs in the EU: the website calls it with region eu-west-1.
import { APP_NAME } from '../_shared/app-name.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { CONSENT_TEXT, tokenFromBytes } from '../_shared/consent.ts'
import {
  confirmEmail,
  confirmLink,
  readBookingCall,
  refusalFor,
  refusedState,
  senderAddress,
  type BookingRefusal,
} from '../_shared/booking.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

const refuse = (status: number, code: BookingRefusal) => reply({ code }, status)

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** A keyed hash: a plain hash of a network address could be undone by trying them all. */
async function keyedHash(key: string, text: string): Promise<string> {
  const encoder = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', k, encoder.encode(text)))
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return refuse(405, 'bad_request')
  // The privacy policy and the consent text share one version (web/src/privacy/policy.ts).
  const call = readBookingCall(await req.json().catch(() => null), CONSENT_TEXT.version)
  if (!call) return refuse(400, 'bad_request')

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } })

  // Requests nobody confirmed in time are deleted here: there is no scheduled job.
  const { error: cleanError } = await admin.rpc('delete_expired_booking_requests')
  if (cleanError) console.error('clean booking requests failed', cleanError.code)

  if (call.action === 'page') {
    const { data: professional, error } = await admin.from('professionals').select('id').eq('booking_slug', call.slug).maybeSingle()
    if (error) return refuse(502, 'failed')
    if (!professional) return refuse(404, 'no_page')
    const { data: types, error: typesError } = await admin
      .from('consult_types')
      .select('id, name, duration_minutes, price_eur')
      .eq('professional_id', professional.id)
      .eq('active', true)
      .order('name')
    if (typesError) return refuse(502, 'failed')
    return reply({ types })
  }

  if (call.action === 'confirm') {
    const { data: confirmed, error } = await admin.rpc('confirm_public_booking', { p_token: call.token })
    if (error) {
      console.error('confirm booking failed', error.code)
      return refuse(502, 'failed')
    }
    if (confirmed === true) return reply({ state: 'confirmed' })
    const { data: request, error: findError } = await admin
      .from('booking_requests')
      .select('email_confirmed_at, expires_at')
      .eq('email_token_hash', await sha256(call.token))
      .maybeSingle()
    if (findError) return refuse(502, 'failed')
    return reply({ state: refusedState(request, new Date()) })
  }

  const brevoKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('AGENDA_EMAIL_FROM') ?? Deno.env.get('CONSENT_EMAIL_FROM')
  const siteUrl = Deno.env.get('SITE_URL')
  if (!brevoKey || !from || !siteUrl) {
    console.error('booking email not configured')
    return refuse(503, 'not_configured')
  }

  const { request } = call
  const token = tokenFromBytes(crypto.getRandomValues(new Uint8Array(32)))
  const address = senderAddress(req.headers)
  const { data: id, error } = await admin.rpc('request_public_booking', {
    p_booking_slug: request.slug,
    p_consult_type_id: request.consultTypeId,
    p_location_id: request.locationId,
    p_starts_at: request.startsAt,
    p_name: request.name,
    p_email: request.email,
    p_phone: request.phone,
    p_note: request.note,
    p_privacy_text_version: request.privacyVersion,
    p_email_token_hash: await sha256(token),
    p_address_hash: address ? await keyedHash(serviceKey, address) : null,
  })
  if (error) {
    const refusal = refusalFor(error.code)
    if (refusal.code === 'failed') console.error('booking request failed', error.code)
    return refuse(refusal.status, refusal.code)
  }

  const email = confirmEmail(request.startsAt, confirmLink(siteUrl, request.slug, token))
  const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: APP_NAME },
      to: [{ email: request.email }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
    }),
  }).catch(() => null)
  if (!sent?.ok) {
    console.error('booking email failed', sent?.status)
    // Without the email it can never be confirmed: the person's contacts are not kept.
    await admin.from('booking_requests').delete().eq('id', id)
    return refuse(502, 'send_failed')
  }
  return reply({ ok: true })
})
