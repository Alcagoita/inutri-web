import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import type { Profile } from './model'

/** Her own row in professionals (the access rules show her only that one). She changes only the two contacts. */
export interface ProfileRepository {
  load(): Promise<Profile>
  save(contacts: { license_number: string | null; phone: string | null }): Promise<void>
}

type DbError = { code?: string; message: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

type Row = Profile & { id: string }

export function supabaseProfileRepository(db: SupabaseClient): ProfileRepository {
  async function own(doing: string): Promise<Row> {
    const { data, error } = await db.from('professionals').select('id, name, email, license_number, phone').limit(1)
    if (error) fail(error, doing)
    const row = (data as Row[] | null)?.[0]
    if (!row) throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
    return row
  }

  return {
    async load() {
      const row = await own('carregar o perfil')
      return { name: row.name, email: row.email, license_number: row.license_number, phone: row.phone }
    },

    async save(contacts) {
      const doing = 'guardar o perfil'
      const row = await own(doing)
      const { error } = await db.from('professionals').update(contacts).eq('id', row.id)
      if (error) fail(error, doing)
    },
  }
}
