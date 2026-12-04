import { FunctionRegion, FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js'
import { fileType } from '../clinical/model'
import { PatientsError } from '../patients/repository'
import type { LinkState } from '../../../supabase/functions/_shared/consent'
import { consentDocumentPath, requestMessage, type Consent, type ConsentRequest, type ManualForm } from './model'

/** Consent on the patient's page (INU-59). The access rules allow only her own professional, with the second step. */
export interface ConsentRepository {
  load(patientId: string): Promise<{ consents: Consent[]; requests: ConsentRequest[] }>
  /** Sends the consent email (server function, Brevo in the EU). */
  request(patientId: string): Promise<void>
  /** Only for a patient without an email; the signed document is optional. */
  recordManual(patientId: string, form: ManualForm): Promise<void>
  /** A 60-second link to the signed document, or null when there is none. */
  documentLink(consentId: string): Promise<string | null>
}

/** The acceptance page (no login). */
export interface ConsentLinkRepository {
  check(token: string): Promise<LinkState>
  accept(token: string): Promise<LinkState>
}

type DbError = { code?: string; message?: string; statusCode?: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code ?? error.statusCode)
  if (error.code === '42501' || error.code === 'PGRST301' || error.statusCode === '403')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const BUCKET = 'clinical'
// The function runs in the EU, like the data (CLAUDE.md rule 12).
const REGION = FunctionRegion.EuWest1

export function supabaseConsentRepository(db: SupabaseClient): ConsentRepository {
  return {
    async load(patientId) {
      const doing = 'carregar o consentimento'
      // Named columns: document_path and token_hash are not readable through the API (INU-58).
      const [consents, requests] = await Promise.all([
        db.from('consents').select('id, method, recorded_by, text_version, accepted_at').eq('patient_id', patientId),
        db.from('consent_requests').select('id, sent_at, expires_at, used_at').eq('patient_id', patientId),
      ])
      return { consents: check(consents, doing) as Consent[], requests: check(requests, doing) as ConsentRequest[] }
    },

    async request(patientId) {
      const { error } = await db.functions.invoke('request-consent', { body: { patientId }, region: REGION })
      if (!error) return
      let code: string | undefined
      if (error instanceof FunctionsHttpError)
        code = await (error.context as Response)
          .json()
          .then((b: { code?: string }) => b.code)
          .catch(() => undefined)
      console.error('request consent', code ?? error)
      throw new PatientsError(requestMessage(code))
    },

    async recordManual(patientId, form) {
      const doing = 'registar o consentimento'
      const id = crypto.randomUUID()
      const path = form.file ? consentDocumentPath(patientId, id, form.file.name) : null
      // The file first: the consent never points to a missing document.
      if (form.file && path)
        check(await db.storage.from(BUCKET).upload(path, form.file, { contentType: fileType(form.file) ?? undefined, upsert: false }), doing)
      const inserted = await db.from('consents').insert({
        id,
        patient_id: patientId,
        text_version: form.text_version.trim(),
        accepted_at: `${form.accepted_on}T12:00:00Z`,
        method: 'manual',
        recorded_by: 'professional',
        document_path: path,
      })
      if (inserted.error) {
        if (path) await db.storage.from(BUCKET).remove([path])
        fail(inserted.error, doing)
      }
    },

    async documentLink(consentId) {
      const path = check(await db.rpc('consent_document_path', { p_consent: consentId }), 'abrir o documento') as string | null
      if (!path) return null
      return (check(await db.storage.from(BUCKET).createSignedUrl(path, 60), 'abrir o documento') as { signedUrl: string }).signedUrl
    },
  }
}

export function supabaseConsentLinkRepository(db: SupabaseClient): ConsentLinkRepository {
  async function call(token: string, action: 'check' | 'accept'): Promise<LinkState> {
    const { data, error } = await db.functions.invoke('consent-link', { body: { token, action }, region: REGION })
    if (error) {
      console.error('consent link', action)
      throw new PatientsError('Não foi possível ligar ao servidor. Tente outra vez daqui a pouco.')
    }
    return (data as { state: LinkState }).state
  }
  return { check: (t) => call(t, 'check'), accept: (t) => call(t, 'accept') }
}
