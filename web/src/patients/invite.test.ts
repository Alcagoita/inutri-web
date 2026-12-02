import { canInvite, inviteFailure, readPatientId } from '../../../supabase/functions/invite-patient/rules'
import { inviteMessage } from './repository'

// Rules of the Edge Function that sends the invite (supabase/functions/invite-patient).
describe('invite rules', () => {
  it('takes only a patient id from the request', () => {
    expect(readPatientId({ patientId: '10000000-0000-0000-0000-000000000001' })).toBe('10000000-0000-0000-0000-000000000001')
    expect(readPatientId({ patientId: 'x; drop table' })).toBeNull()
    expect(readPatientId(null)).toBeNull()
    expect(readPatientId('texto')).toBeNull()
  })

  it('invites only a patient the caller can see, not active or deactivated', () => {
    const email = 'eva.l@exemplo.pt'
    expect(canInvite(null)).toEqual({ ok: false, status: 404, code: 'not_found' })
    expect(canInvite({ status: 'invited', email })).toEqual({ ok: true })
    expect(canInvite({ status: 'active', email })).toMatchObject({ ok: false, code: 'already_active' })
    expect(canInvite({ status: 'deactivated', email })).toMatchObject({ ok: false, code: 'deactivated' })
  })

  it('invites a patient without the app only when she has an email', () => {
    expect(canInvite({ status: 'no_app', email: 'eva.l@exemplo.pt' })).toEqual({ ok: true })
    expect(canInvite({ status: 'no_app', email: null })).toEqual({ ok: false, status: 409, code: 'no_email' })
    expect(inviteMessage('no_email')).toBe('Esta paciente ainda não tem email. Acrescente-o antes de enviar o convite.')
  })

  it('turns Supabase Auth errors into refusals', () => {
    expect(inviteFailure('email_exists')).toMatchObject({ status: 409, code: 'email_has_account' })
    expect(inviteFailure('over_email_send_rate_limit')).toMatchObject({ status: 429, code: 'too_many_emails' })
    expect(inviteFailure(undefined)).toMatchObject({ status: 502, code: 'send_failed' })
  })

  it('has a Portuguese message for each refusal, never the raw code', () => {
    expect(inviteMessage('email_has_account')).toBe('Este email já tem uma conta. Confirme o email da paciente.')
    expect(inviteMessage('weird')).toBe('O email do convite não seguiu. Tente outra vez daqui a pouco.')
  })
})
