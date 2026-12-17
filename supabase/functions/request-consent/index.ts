// INU-59: asks a patient's consent by email. Creates the request (only the token's hash is stored) and sends the
// email through Brevo (EU) with the consent text and the link. The link carries only the token: no name, no health data.
//
// Called by the website with { patientId } only. The patient is read and the request written with the caller's own
// session, so the access rules decide: only her own professional, with the second step, and only a patient with an
// email (INU-58). Secrets set in Supabase, never in the repository: BREVO_API_KEY, CONSENT_EMAIL_FROM,
// SITE_URL. The sender name is the app's name (_shared/app-name.ts). Runs in the EU: the website calls it with region eu-west-1.
import { APP_NAME } from '../_shared/app-name.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import {
  CONSENT_TEXT,
  canRequest,
  consentEmail,
  consentLink,
  expiresAt,
  readPatientId,
  tokenFromBytes,
  type RequestAnswer,
} from '../_shared/consent.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(answer: RequestAnswer): Response {
  return new Response(JSON.stringify(answer), {
    status: answer.ok ? 200 : answer.status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply({ ok: false, status: 405, code: 'bad_request' })

  const authorization = req.headers.get('Authorization')
  if (!authorization) return reply({ ok: false, status: 401, code: 'not_signed_in' })
  const patientId = readPatientId(await req.json().catch(() => null))
  if (!patientId) return reply({ ok: false, status: 400, code: 'bad_request' })

  const brevoKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('CONSENT_EMAIL_FROM')
  const siteUrl = Deno.env.get('SITE_URL')
  if (!brevoKey || !from || !siteUrl) return reply({ ok: false, status: 503, code: 'not_configured' })

  const url = Deno.env.get('SUPABASE_URL')!
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  })
  const { data: patient } = await asCaller.from('patients').select('id, email').eq('id', patientId).maybeSingle()
  const { data: consents } = await asCaller.from('consents').select('id').eq('patient_id', patientId).limit(1)
  const refused = canRequest(patient, (consents ?? []).length > 0)
  if (refused) return reply(refused)

  const token = tokenFromBytes(crypto.getRandomValues(new Uint8Array(32)))
  const expires = expiresAt(new Date())
  const { data: request, error } = await asCaller
    .from('consent_requests')
    .insert({ patient_id: patientId, text_version: CONSENT_TEXT.version, token_hash: await sha256(token), expires_at: expires.toISOString() })
    .select('id')
    .single()
  if (error || !request) {
    console.error('consent request failed', error?.code)
    return reply({ ok: false, status: error?.code === '42501' ? 403 : 502, code: error?.code === '42501' ? 'not_found' : 'send_failed' })
  }

  const email = consentEmail(consentLink(siteUrl, token), expires)
  const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: from, name: APP_NAME },
      to: [{ email: patient!.email }],
      subject: email.subject,
      htmlContent: email.html,
      textContent: email.text,
    }),
  }).catch(() => null)

  if (!sent?.ok) {
    console.error('consent email failed', sent?.status)
    // The request is removed, so the website does not show "Pedido enviado" for an email that never left.
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    await admin.from('consent_requests').delete().eq('id', request.id)
    return reply({ ok: false, status: 502, code: 'send_failed' })
  }
  return reply({ ok: true, expiresAt: expires.toISOString() })
})
