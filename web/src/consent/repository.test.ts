import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseConsentLinkRepository, supabaseConsentRepository } from './repository'

type Call = { table?: string; op: string; args: unknown[] }

// A small stand-in for the Supabase client. Made-up data only.
function fakeDb(opts: { insertError?: unknown; invoke?: { data?: unknown; error?: unknown }; path?: string | null } = {}) {
  const calls: Call[] = []
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'insert', 'eq']) {
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args })
        return chain
      }
    }
    chain.then = (resolve: (v: unknown) => void) =>
      resolve({ data: [], error: calls.at(-1)?.op === 'insert' ? (opts.insertError ?? null) : null })
    return chain
  }
  const bucket = (name: string) => ({
    upload: async (...args: unknown[]) => (calls.push({ table: name, op: 'upload', args }), { data: {}, error: null }),
    remove: async (...args: unknown[]) => (calls.push({ table: name, op: 'remove', args }), { data: {}, error: null }),
    createSignedUrl: async (...args: unknown[]) => (calls.push({ table: name, op: 'sign', args }), { data: { signedUrl: 'https://x/s' }, error: null }),
  })
  const db = {
    from: builder,
    storage: { from: bucket },
    rpc: async (...args: unknown[]) => (calls.push({ op: 'rpc', args }), { data: opts.path ?? null, error: null }),
    functions: {
      invoke: async (...args: unknown[]) => (calls.push({ op: 'invoke', args }), { data: opts.invoke?.data ?? null, error: opts.invoke?.error ?? null }),
    },
  }
  return { db: db as unknown as SupabaseClient, calls }
}

const pdf = new File(['x'], 'assinado.pdf', { type: 'application/pdf' })

describe('supabaseConsentRepository', () => {
  it('reads named columns only: never document_path or a token hash', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsentRepository(db).load('p1')
    expect(calls.filter((c) => c.op === 'select').map((c) => [c.table, c.args[0]])).toEqual([
      ['consents', 'id, method, recorded_by, text_version, accepted_at'],
      ['consent_requests', 'id, sent_at, expires_at, used_at'],
    ])
  })

  it('asks by email through the server function in the EU, with the patient id only', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsentRepository(db).request('p1')
    expect(calls[0].args).toEqual(['request-consent', { body: { patientId: 'p1' }, region: FunctionRegion.EuWest1 }])
  })

  it('explains a refusal from the server function', async () => {
    const error = new FunctionsHttpError(new Response(JSON.stringify({ code: 'no_email' }), { status: 409 }))
    const { db } = fakeDb({ invoke: { error } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(supabaseConsentRepository(db).request('p1')).rejects.toThrow('Esta paciente não tem email. Registe o consentimento manual.')
  })

  it('records a manual consent with the signed document in the private bucket, file first', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsentRepository(db).recordManual('p1', { accepted_on: '2026-12-02', text_version: ' v1 ', file: pdf })
    expect(calls[0]).toMatchObject({ table: 'clinical', op: 'upload' })
    const path = calls[0].args[0] as string
    expect(path).toMatch(/^p1\/consentimento-.+\.pdf$/)
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toMatchObject({
      patient_id: 'p1',
      text_version: 'v1',
      accepted_at: '2026-12-02T12:00:00Z',
      method: 'manual',
      recorded_by: 'professional',
      document_path: path,
    })
  })

  it('removes the file when the consent cannot be saved', async () => {
    const { db, calls } = fakeDb({ insertError: { code: '42501' } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(
      supabaseConsentRepository(db).recordManual('p1', { accepted_on: '2026-12-02', text_version: 'v1', file: pdf }),
    ).rejects.toThrow('A sessão terminou ou não tem acesso. Entre de novo.')
    expect(calls.at(-1)).toMatchObject({ table: 'clinical', op: 'remove' })
  })

  it('records without a document', async () => {
    const { db, calls } = fakeDb()
    await supabaseConsentRepository(db).recordManual('p1', { accepted_on: '2026-12-02', text_version: 'v1', file: null })
    expect(calls.some((c) => c.op === 'upload')).toBe(false)
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toMatchObject({ document_path: null })
  })

  it('opens the signed document through the database function', async () => {
    const { db, calls } = fakeDb({ path: 'p1/consentimento-c1.pdf' })
    expect(await supabaseConsentRepository(db).documentLink('c1')).toBe('https://x/s')
    expect(calls[0].args).toEqual(['consent_document_path', { p_consent: 'c1' }])
    expect(calls[1].args).toEqual(['p1/consentimento-c1.pdf', 60])
  })
})

describe('supabaseConsentLinkRepository', () => {
  it('checks and accepts with the token only', async () => {
    const { db, calls } = fakeDb({ invoke: { data: { state: 'accepted' } } })
    expect(await supabaseConsentLinkRepository(db).accept('tok')).toBe('accepted')
    expect(calls[0].args).toEqual(['consent-link', { body: { token: 'tok', action: 'accept' }, region: FunctionRegion.EuWest1 }])
  })
})
