import { useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { supabaseAuth } from './auth/supabaseAuth'
import { FoodsPage } from './foods/FoodsPage'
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
  const { api, repository } = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    if (!config) return { api: null, repository: null }
    const client = supabase(config)
    return { api: supabaseAuth(client), repository: supabaseFoodsRepository(client) }
  }, [])

  if (hash === '#/alimentos') return <App api={api}>{() => <FoodsPage repository={repository} />}</App>
  return <App api={api} />
}
