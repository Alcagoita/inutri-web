import { useEffect, useMemo, useState } from 'react'
import { App } from './App'
import { FoodsPage } from './foods/FoodsPage'
import { supabaseFoodsRepository } from './foods/repository'
import { readServerConfig, supabase } from './server'

/** The website's pages, by address hash. Until login exists (INU-6), every other address shows the entry screen. */
export function Routes() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])

  const repository = useMemo(() => {
    const config = readServerConfig(import.meta.env)
    return config ? supabaseFoodsRepository(supabase(config)) : null
  }, [])

  if (hash === '#/alimentos') return <FoodsPage repository={repository} />
  return <App />
}
