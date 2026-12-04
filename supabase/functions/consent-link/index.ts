// INU-59: the consent page's server side. The page has no login: it sends only the token from the email's link.
// "check" says whether the link can still be used; "accept" calls accept_consent(token) in the database (INU-58),
// which writes the email consent once, before the link expires. It never says whose link it is.
// Called without a session (verify_jwt is off for this function in config.jsonc). Runs in the EU.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { linkState, readLinkBody, type LinkState } from '../_shared/consent.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(state: LinkState | 'bad_request', status = 200): Response {
  return new Response(JSON.stringify({ state }), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply('bad_request', 405)
  const body = readLinkBody(await req.json().catch(() => null))
  // A malformed token is simply not a valid link.
  if (!body) return reply('invalid')

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const find = async () =>
    (await admin.from('consent_requests').select('used_at, expires_at').eq('token_hash', await sha256(body.token)).maybeSingle()).data

  if (body.action === 'accept') {
    const { data: accepted, error } = await admin.rpc('accept_consent', { p_token: body.token })
    if (error) {
      console.error('accept failed', error.code)
      return reply('bad_request', 502)
    }
    if (accepted === true) return reply('accepted')
  }
  return reply(linkState(await find(), new Date()))
})
