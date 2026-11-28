import { parse as parseYaml } from 'yaml'

export interface Case {
  name: string
  citation?: string
  gr?: string | number
  match?: string[]
  year?: number | string
  note?: string
}

/**
 * Parse YAML text into the validated case list the downloader expects.
 * Throws Error with a user-facing message if anything is invalid.
 */
export function validate(text: string): Case[] {
  let raw: unknown
  try {
    raw = parseYaml(text)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`not valid yaml: ${msg.split(/\r?\n/)[0]}`)
  }

  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('no cases found')
  }

  const cases: Case[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`case ${i + 1} has no name`)
    }
    const rec = item as Record<string, unknown>
    const name = rec.name
    if (!name || typeof name !== 'string') {
      throw new Error(`case ${i + 1} has no name`)
    }
    const hasCitation = rec.citation !== undefined && rec.citation !== null && String(rec.citation).trim() !== ''
    const hasGr = rec.gr !== undefined && rec.gr !== null && String(rec.gr).trim() !== ''
    if (!hasCitation && !hasGr) {
      throw new Error(`${name}: needs a citation or gr`)
    }

    const c: Case = { name }
    if (hasCitation) c.citation = String(rec.citation)
    if (hasGr) {
      c.gr = typeof rec.gr === 'number' ? rec.gr : String(rec.gr)
    }
    if (rec.note !== undefined && rec.note !== null && String(rec.note) !== '') {
      c.note = String(rec.note)
    }
    if (typeof rec.match === 'string') {
      c.match = [rec.match]
    } else if (Array.isArray(rec.match)) {
      c.match = rec.match.map((m) => String(m))
    }
    if (rec.year !== undefined && rec.year !== null && String(rec.year) !== '') {
      c.year = typeof rec.year === 'number' ? rec.year : String(rec.year)
    }
    cases.push(c)
  }

  return cases
}
