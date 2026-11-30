import { checkServer, readServerConfig } from './server'

const config = { url: 'https://example-ref.supabase.co', publishableKey: 'test-publishable-key' }

describe('readServerConfig', () => {
  it('returns null when the address or the key is missing', () => {
    expect(readServerConfig({})).toBeNull()
    expect(readServerConfig({ VITE_SUPABASE_URL: config.url })).toBeNull()
    expect(readServerConfig({ VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })).toBeNull()
  })

  it('accepts a https address and drops the trailing slash', () => {
    expect(readServerConfig({ VITE_SUPABASE_URL: `${config.url}/`, VITE_SUPABASE_PUBLISHABLE_KEY: ' test-publishable-key ' })).toEqual(config)
  })

  it('refuses plain http except for a local Supabase', () => {
    expect(readServerConfig({ VITE_SUPABASE_URL: 'http://example.com', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })).toBeNull()
    expect(readServerConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })).toEqual({
      url: 'http://127.0.0.1:54321',
      publishableKey: 'k',
    })
  })
})

describe('checkServer', () => {
  it('is not configured without a config, and makes no request', async () => {
    const fetchFn = vi.fn()
    expect(await checkServer(null, fetchFn)).toBe('not-configured')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('asks the Auth health endpoint with the publishable key', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    expect(await checkServer(config, fetchFn)).toBe('connected')
    expect(fetchFn).toHaveBeenCalledWith('https://example-ref.supabase.co/auth/v1/health', {
      headers: { apikey: 'test-publishable-key' },
    })
  })

  it('is unreachable on an error answer or a network failure', async () => {
    expect(await checkServer(config, vi.fn().mockResolvedValue(new Response('', { status: 503 })))).toBe('unreachable')
    expect(await checkServer(config, vi.fn().mockRejectedValue(new TypeError('offline')))).toBe('unreachable')
  })
})
