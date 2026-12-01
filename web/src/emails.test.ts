import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Vitest runs from web/, so the templates are one level up.
const dir = resolve(process.cwd(), '../supabase/templates') + '/'
const templates = readdirSync(dir).filter((f) => f.endsWith('.html'))

// Only these Supabase variables may appear: a link, a token and the site address. No names, emails or metadata.
const ALLOWED = new Set(['.SiteURL', '.TokenHash', '.Token', '.ConfirmationURL'])
// Health data and advice never go in an email (CLAUDE.md rules 11 and 12, "Notification and email texts never carry health data").
const FORBIDDEN = /peso|medi[cç]|dose|glp|ozempic|wegovy|mounjaro|kg\b|cintura|anca|plano|feedback|cl[ií]nic|sa[uú]de|emagrec|milagre|r[aá]pid/i

describe('email templates', () => {
  it('has the three emails', () => {
    expect(templates.sort()).toEqual(['invite.html', 'magic_link.html', 'recovery.html'])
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
