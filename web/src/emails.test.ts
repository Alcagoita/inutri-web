import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_NAME } from '../../supabase/functions/_shared/app-name'
import { parseProperties } from './properties'

// Vitest runs from web/, so the templates are one level up.
const dir = resolve(process.cwd(), '../supabase/templates') + '/'
const templates = readdirSync(dir).filter((f) => f.endsWith('.html'))

// Only the one-time code may appear. No names, emails or metadata.
const ALLOWED = new Set(['.Token'])
// Health data and advice never go in an email (CLAUDE.md rules 11 and 12, "Notification and email texts never carry health data").
const FORBIDDEN = /peso|medi[cç]|dose|glp|ozempic|wegovy|mounjaro|kg\b|cintura|anca|plano|feedback|cl[ií]nic|sa[uú]de|emagrec|milagre|r[aá]pid/i

describe('email templates', () => {
  it('has the two patient emails', () => {
    expect(templates.sort()).toEqual(['invite.html', 'recovery.html'])
  })
  it('the invite says where to type the code: «Primeiro acesso» (INU-117)', () => {
    expect(readFileSync(dir + 'invite.html', 'utf8')).toContain('Abre a app, toca em «Primeiro acesso» e escreve este código')
  })
  it.each(templates)('%s uses only allowed variables', (file) => {
    const vars = [...readFileSync(dir + file, 'utf8').matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1])
    for (const v of vars) expect(ALLOWED.has(v), `${file}: ${v}`).toBe(true)
  })
  it.each(templates)('%s carries no health data or promises', (file) => {
    const text = readFileSync(dir + file, 'utf8').replace(/<[^>]+>/g, ' ')
    expect(text).not.toMatch(FORBIDDEN)
  })
})

// The sender name comes from the one place with the app's name (INU-117): config/app.properties.
describe('email sender name', () => {
  const name = parseProperties(readFileSync(resolve(process.cwd(), '../config/app.properties'), 'utf8')).APP_NAME
  it('the Edge Functions use the app name', () => {
    expect(APP_NAME).toBe(name)
  })
  it('the Supabase emails use the app name', () => {
    const config = readFileSync(resolve(process.cwd(), '../supabase/config.jsonc'), 'utf8')
    expect(config).toMatch(new RegExp(`"sender_name":\\s*"${name}"`))
  })
  it('no Edge Function takes the sender name from elsewhere', () => {
    const dir = resolve(process.cwd(), '../supabase/functions') + '/'
    for (const fn of readdirSync(dir).filter((d) => !d.startsWith('_'))) {
      const code = readFileSync(`${dir}${fn}/index.ts`, 'utf8')
      expect(code, fn).not.toMatch(/FROM_NAME/)
      if (code.includes('sender:')) expect(code, fn).toMatch(/name: APP_NAME/)
    }
  })
})
