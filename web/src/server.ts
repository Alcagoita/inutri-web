import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface ServerConfig {
  url: string
  publishableKey: string
}

export type ServerStatus = 'not-configured' | 'checking' | 'connected' | 'unreachable'

/** Reads the Supabase address and publishable key; null when either is missing or not a https address. */
export function readServerConfig(env: {
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
}): ServerConfig | null {
  const url = env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '')
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!url || !publishableKey) return null
  if (!/^https:\/\/[^/]+$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) return null
  return { url, publishableKey }
}

let client: SupabaseClient | null = null

/** The one Supabase client of the website (official client). */
export function supabase(config: ServerConfig): SupabaseClient {
  client ??= createClient(config.url, config.publishableKey)
  return client
}

/** Asks Supabase Auth whether it is up. Sends no personal data. */
export async function checkServer(
  config: ServerConfig | null,
  fetchFn: typeof fetch = fetch,
): Promise<ServerStatus> {
  if (!config) return 'not-configured'
  try {
    const response = await fetchFn(`${config.url}/auth/v1/health`, {
      headers: { apikey: config.publishableKey },
    })
    return response.ok ? 'connected' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}
