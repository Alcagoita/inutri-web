/** Reads `KEY=value` lines (the format of config/app.properties). Blank lines are skipped. */
export function parseProperties(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    result[line.slice(0, eq).trim()] = line.slice(eq + 1).trim()
  }
  return result
}
