import type { SupabaseClient } from '@supabase/supabase-js'

/** Same minimum as `auth.minimum_password_length` in supabase/config.jsonc. */
export const MIN_PASSWORD_LENGTH = 10

export type LinkType = 'invite' | 'recovery'

export interface PasswordLink {
  tokenHash: string
  type: LinkType
}

/** Reads the link from the email (`?token_hash=…&type=invite|recovery`); null when it is missing or odd. */
export function readPasswordLink(search: string): PasswordLink | null {
  const params = new URLSearchParams(search)
  const tokenHash = params.get('token_hash')?.trim()
  const type = params.get('type')
  if (!tokenHash || (type !== 'invite' && type !== 'recovery')) return null
  return { tokenHash, type }
}

/** Returns the message to show, or null when the password is acceptable. */
export function passwordProblem(password: string, confirmation: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `A palavra-passe precisa de pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`
  if (password !== confirmation) return 'As duas palavras-passe não são iguais.'
  return null
}

export type SetPasswordResult = 'done' | 'link-invalid' | 'failed'

/** Confirms the email link, then saves the new password. Signs out afterwards: the person continues in the app. */
export async function setPassword(
  client: Pick<SupabaseClient, 'auth'>,
  link: PasswordLink,
  password: string,
): Promise<SetPasswordResult> {
  const verified = await client.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type })
  if (verified.error) return 'link-invalid'
  const updated = await client.auth.updateUser({ password })
  if (updated.error) return 'failed'
  await client.auth.signOut()
  return 'done'
}

/** Sends the recovery email. Always looks the same, so it never reveals whether an email has an account. */
export async function requestRecovery(
  client: Pick<SupabaseClient, 'auth'>,
  email: string,
  origin: string,
): Promise<void> {
  await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin}/palavra-passe` })
}
