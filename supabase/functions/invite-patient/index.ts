// INU-7: sends a patient the invite email (a 6-digit code, no link, template from INU-24) and
// creates her account in Supabase Auth on the first invite. Sending it again sends a new code.
//
// Called by the website with { patientId } only. The patient is read with the caller's own session,
// so the access rules decide: only her own professional, with the login's second step (INU-6).
// The service key, needed to invite, never leaves Supabase (it is set by Supabase itself).
// Runs in the EU: the website calls it with region eu-west-1.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { canInvite, inviteFailure, readPatientId, type InviteAnswer } from './rules.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(answer: InviteAnswer): Response {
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
  const patientId = readPatientId(await req.json().catch(() => null))
  if (!patientId) return reply({ ok: false, status: 400, code: 'bad_request' })

  const url = Deno.env.get('SUPABASE_URL')!
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  })
  const { data: patient } = await asCaller.from('patients').select('id, email, status').eq('id', patientId).maybeSingle()
  const allowed = canInvite(patient)
  if (!allowed.ok) return reply(allowed)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { error } = await admin.auth.admin.inviteUserByEmail(patient!.email!)
  if (error) {
    console.error('invite failed', error.code)
    return reply(inviteFailure(error.code))
  }

  // A patient without the app becomes invited; both change together, as the database requires (INU-50).
  await asCaller.from('patients').update({ status: 'invited', invited_at: new Date().toISOString() }).eq('id', patientId)
  return reply({ ok: true })
})
