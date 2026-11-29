/**
 * Turn syllabus text (copy-pasted from a PDF) into a draft cases YAML.
 *
 * Pure TypeScript port of python/syllabus_parser.py (zero Electron dependencies).
 * A case is any line with a reporter citation (`158 SCRA 549`, `50 PHIL 259`) or a G.R. No.;
 * headings and other lines without one are kept only as YAML comments.
 */

export const CITATION = /\b(\d{1,4})\s+(SCRA|PHIL\.?|Phil\.?|OG|O\.G\.)\s+(\d{1,5})\b/
export const BARE_CITATION = /\b(\d{1,4})\s+(\d{1,5})\s*(?=\[\d{4}\])/ // "224 738 [1993]": reporter left out
export const GR = /\bG\.?\s*R\.?\s*(?:Nos?\.?\s*)?([A-Z]-\s*)?(\d[\d-]*)/i // "GR 1", "L-1", "E-02219"
export const BRACKET_YEAR = /\[(\d{4})\]/
const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?'
export const DATE_YEAR = new RegExp(`\\b${MONTH}\\s+\\d{1,2},\\s*(\\d{4})`)
export const BULLET = /^\s*(?:[•●▪◦·*]|-(?=\s)|\d+[.)](?=\s))\s*/
export const OPTIONAL = /^\s*OPTIONAL\s*:\s*/i
export const NEW = /^\s*\(NEW\)\s*/i
export const LEAD_IN = /^\s*(See also|See|Read with|Compare with|Compare|Cf\.?)\s*:?\s+/i // "See also: X v. Y"
// A line ending like this is cut mid-citation or mid-name, so the next line always continues it.
export const DANGLING = /(?:\bG\.?\s*R\.?(?:\s*Nos?\.?)?|\bNos?\.|\bvs?\.|[–—&-]|\band)$/i
// After a trailing comma, the next line continues it only if it looks like the rest of a date/number list.
export const AFTER_COMMA = new RegExp(`^(?:[^A-Z]|${MONTH}\\s|[A-Z]-\\d)`)
// Where a line holding two cases splits: "; " or " and " followed by another "X v. Y".
export const SPLIT = /\s*(?:;|\band\b)\s+/g
export const PARTIES = /\bvs?\.\s/

// Words that don't identify a case title, so they're never used as `match` words.
export const STOP = new Set([
  'the',
  'of',
  'and',
  'for',
  'in',
  'on',
  'et',
  'al',
  'inc',
  'corp',
  'co',
  'vs',
  'people',
  'republic',
  'government',
  'philippines',
  'philippine',
  'islands',
  'ca',
  'op',
  'comelec',
  'court',
  'appeals',
  'dir',
  'gen',
  'sec',
  'hon',
  'jr',
  'sr',
  'ii',
  'iii',
  'iv',
  'national',
  'executive',
  'secretary',
  'office',
  'president'
])

export interface ParsedCase {
  name: string
  citation?: string
  gr?: string
  note?: string
  match: string[]
  year?: number
}

export type ParseItem =
  | { kind: 'heading'; value: string }
  | { kind: 'case'; value: [ParsedCase, string[]] }

function matchAtStart(re: RegExp, line: string): RegExpExecArray | null {
  const m = re.exec(line)
  return m && m.index === 0 ? m : null
}

function countChar(s: string, ch: string): number {
  let n = 0
  for (const c of s) {
    if (c === ch) n++
  }
  return n
}

export function hasCase(line: string): boolean {
  return CITATION.test(line) || BARE_CITATION.test(line) || GR.test(line)
}

export function startsWithCitation(line: string): boolean {
  return (
    matchAtStart(CITATION, line) !== null ||
    matchAtStart(BARE_CITATION, line) !== null ||
    matchAtStart(GR, line) !== null
  )
}

export function continues(prev: string, line: string): boolean {
  // Whether `line` is the wrapped rest of `prev` rather than a line of its own.
  if (startsWithCitation(line) || DANGLING.test(prev)) {
    // "… v. COA –" / "437 SCRA 655 [2004]"
    return true
  }
  if (matchAtStart(BRACKET_YEAR, line)) {
    // "… – 668 SCRA 1" / "[2012] (note)"
    return hasCase(prev)
  }
  if (!hasCase(prev)) {
    return false
  }
  if (prev.endsWith(',')) {
    // "…, G.R. No. 251816, November 23," / "2021 (…)"
    return AFTER_COMMA.test(line)
  }
  // A note still open: wrapped notes start lowercase or with punctuation, or close the note
  // ("… delegated to" / "LGUs)"); headings start uppercase with balanced brackets.
  return (
    countChar(prev, '(') > countChar(prev, ')') &&
    !BULLET.test(line) &&
    !hasCase(line) &&
    (!/^\p{Lu}/u.test(line) || countChar(line, ')') > countChar(line, '('))
  )
}

export function logicalLines(text: string): string[] {
  // Join the PDF's wrapped lines back onto the line they belong to; drop bare page numbers.
  const out: string[] = []
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (out.length > 0 && continues(out[out.length - 1], line)) {
      const prev = out[out.length - 1]
      const glue = /\S-$/.test(prev) ? '' : ' ' // "E-" + "02235", "vis-" + "a-vis"
      out[out.length - 1] = prev + glue + line
    } else if (!/^\p{Nd}+$/u.test(line)) {
      out.push(line)
    }
  }
  return out
}

export function splitCases(line: string): string[] {
  // Split a line naming two cases ("A v. B, GR 1; C v. D, GR 2") into one line per case.
  // Only splits where both sides have a citation and the right side starts with its own "X v. Y",
  // so "Guingona v. Gonzales – 214 SCRA 789 and MR – 219 SCRA 326" stays one case.
  for (const m of line.matchAll(SPLIT)) {
    const idx = m.index!
    const left = line.slice(0, idx)
    const right = line.slice(idx + m[0].length)
    const starts = [CITATION, BARE_CITATION, GR]
      .map((p) => p.exec(right))
      .filter((r): r is RegExpExecArray => r !== null)
      .map((r) => r.index)
    const first = starts.length > 0 ? Math.min(...starts) : -1
    if (hasCase(left) && first > 0 && PARTIES.test(right.slice(0, first))) {
      return [left, ...splitCases(right)]
    }
  }
  return [line]
}

export function matchWords(name: string): string[] {
  const words: string[] = []
  const splitMatch = /\s+v(?:s)?\.?\s+/.exec(name)
  const parties = splitMatch
    ? [name.slice(0, splitMatch.index), name.slice(splitMatch.index + splitMatch[0].length)]
    : [name]
  for (const party of parties) {
    for (const w of party.split(/[\s\-–.,()]+/)) {
      if (w.length >= 3 && /^\p{L}+$/u.test(w) && !STOP.has(w.toLowerCase()) && !words.includes(w)) {
        words.push(w)
      }
    }
  }
  if (words.length > 0) return words.slice(0, 4)
  const trimmed = name.trim()
  return trimmed ? [trimmed.split(/\s+/)[0]] : []
}

export function parseCase(rawLine: string): [ParsedCase, string[]] {
  let line = rawLine.replace(BULLET, '')
  const tags: string[] = []
  while (true) {
    const opt = OPTIONAL.exec(line)
    if (opt) {
      tags.push('OPTIONAL')
      line = line.slice(opt[0].length)
      continue
    }
    const nw = NEW.exec(line)
    if (nw) {
      tags.push('NEW')
      line = line.slice(nw[0].length)
      continue
    }
    break
  }

  const lead = LEAD_IN.exec(line)
  if (lead) {
    line = line.slice(lead[0].length)
  }

  const checks: string[] = []
  let citation: string | undefined
  let grValue: string | undefined

  const cite = CITATION.exec(line)
  const gr = GR.exec(line)
  const bare = cite ? null : BARE_CITATION.exec(line)

  if (cite) {
    const reporter =
      cite[2] === 'SCRA' ? 'SCRA' : cite[2].toLowerCase().startsWith('phil') ? 'Phil' : 'O.G.'
    citation = `${cite[1]} ${reporter} ${cite[3]}`
  } else if (bare) {
    citation = `${bare[1]} SCRA ${bare[2]}`
    checks.push(`syllabus says "${bare[0].trim()}"; assumed SCRA`)
  }
  if (gr) {
    grValue = (gr[1] ?? '').replace(/ /g, '') + gr[2]
  }

  const starts = [cite, bare, gr]
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m.index)
  const minStart = Math.min(...starts)
  let name = line.slice(0, minStart)
  const rest = line.slice(minStart)

  name = name
    .trim()
    .replace(/\s*[–—-]\s*/g, '-')
    .replace(/^[ ,:-]+|[ ,:-]+$/g, '') // "Velicaria – Grafel" -> "Velicaria-Grafel"
  name = name.replace(/\s+/g, ' ')
  if (!name) {
    // nothing before the citation; shouldn't happen once wrapped lines are rejoined
    checks.push('no case name in the syllabus line; fill in `name` and `match`')
  }

  const shownName = name || citation || `G.R. No. ${grValue}`
  const fullName = shownName + tags.map((t) => ` (${t})`).join('')

  // Preserve exact Python key insertion order: name, citation?, gr?, note?, match, year?
  const parsed: ParsedCase = { name: fullName, match: [] }
  if (citation !== undefined) parsed.citation = citation
  if (grValue !== undefined) parsed.gr = grValue

  const noteMatch = /\((.*)/.exec(rest)
  let text = ''
  if (noteMatch) {
    text = noteMatch[1].trim()
    if (text.endsWith(')') && countChar(text, '(') < countChar(text, ')')) {
      text = text.slice(0, -1)
    }
  }
  if (lead) {
    // keep "See also" / "Read with" as context instead of in the name
    text = lead[1] + (text.trim() ? `: ${text.trim()}` : '')
  }
  if (text.trim()) {
    parsed.note = text.trim()
  }

  parsed.match = matchWords(name)
  const yearMatch = BRACKET_YEAR.exec(rest) || DATE_YEAR.exec(rest)
  if (yearMatch) {
    parsed.year = parseInt(yearMatch[1], 10)
  }

  return [parsed, checks]
}

export function parse(text: string): ParseItem[] {
  const items: ParseItem[] = []
  for (const line of logicalLines(text)) {
    if (hasCase(line)) {
      for (const part of splitCases(line)) {
        items.push({ kind: 'case', value: parseCase(part) })
      }
    } else {
      items.push({ kind: 'heading', value: line })
    }
  }
  return items
}

function q(s: string): string {
  return JSON.stringify(s) // a JSON string is a valid YAML string
}

export function toYaml(text: string, source = 'syllabus'): string {
  const items = parse(text)
  const n = items.filter((item) => item.kind === 'case').length
  const lines = [
    `# Cases from ${source} (${n} found), in syllabus order. Check and edit before downloading.`,
    '# Each case is searched by `citation` first, then by `gr` (G.R. No.).',
    "# `match`: any one of these words must appear in CDAsia's title. `note`: the prof's note.",
    '# `year`: used to pick between several hits. Lines starting with # are ignored.',
    ''
  ]
  for (const item of items) {
    if (item.kind === 'heading') {
      lines.push(`# ${item.value}`)
      continue
    }
    const [c, checks] = item.value
    for (const check of checks) {
      lines.push(`# CHECK: ${check}`)
    }
    // Emit keys in the exact Python dict order: name, citation, gr, note, match, year
    const entries: Array<[string, string | string[] | number]> = [['name', c.name]]
    if (c.citation !== undefined) entries.push(['citation', c.citation])
    if (c.gr !== undefined) entries.push(['gr', c.gr])
    if (c.note !== undefined) entries.push(['note', c.note])
    entries.push(['match', c.match])
    if (c.year !== undefined) entries.push(['year', c.year])

    for (let i = 0; i < entries.length; i++) {
      const [k, v] = entries[i]
      const lead = i === 0 ? '- ' : '  '
      if (k === 'match') {
        const arr = v as string[]
        lines.push(`${lead}${k}: [${arr.map(q).join(', ')}]`)
      } else if (k === 'year') {
        lines.push(`${lead}${k}: ${v}`)
      } else {
        lines.push(`${lead}${k}: ${q(String(v))}`)
      }
    }
    lines.push('')
  }
  return lines.join('\n')
}
