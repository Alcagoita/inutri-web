import { useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { supabaseAuth } from './auth/supabaseAuth'
import { FoodsPage } from './foods/FoodsPage'
import { PatientsPage } from './patients/PatientsPage'
import { supabasePatientsRepository } from './patients/repository'
import { Shell } from './Shell'
import { supabaseFoodsRepository } from './foods/repository'
import { readServerConfig, supabase } from './server'

/** The website's pages, by address hash. Every page sits behind the two-step login (INU-6): nothing shows before both steps are done. */
export function Routes() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  // One Supabase client for login and data, so the food base uses the signed-in session.
  const { api, foods, patients } = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    if (!config) return { api: null, foods: null, patients: null }
    const client = supabase(config)
    return {
      api: supabaseAuth(client),
      foods: supabaseFoodsRepository(client),
      patients: supabasePatientsRepository(client),
    }
  }, [])

  const section = hash === '#/alimentos' ? 'alimentos' : 'pacientes'
  return (
    <App api={api}>
      {(session) => (
        <Shell current={section} name={session.name} signOut={session.signOut}>
          {section === 'alimentos' ? <FoodsPage repository={foods} /> : <PatientsPage repository={patients} />}
        </Shell>
      )}
    </App>
  )
}
