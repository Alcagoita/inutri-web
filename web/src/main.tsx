import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './styles.css'
import { App } from './App'
import { readServerConfig, supabase } from './server'
import { supabaseAuth } from './auth/supabaseAuth'

const config = readServerConfig(import.meta.env)
const api = config ? supabaseAuth(supabase(config)) : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={api} />
  </StrictMode>,
)
