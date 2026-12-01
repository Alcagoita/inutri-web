import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './styles.css'
import { App } from './App'
import { PasswordPage } from './PasswordPage'
import { readServerConfig, supabase } from './server'

function PasswordRoute() {
  const config = readServerConfig(import.meta.env)
  return (
    <PasswordPage
      client={config ? supabase(config) : null}
      search={window.location.search}
      origin={window.location.origin}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/palavra-passe' ? <PasswordRoute /> : <App />}
  </StrictMode>,
)
