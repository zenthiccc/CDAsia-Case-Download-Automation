import type { Case } from './cases'

export interface SearchRow {
  index: number
  ref: string
  title: string
  date: string
}

/** Lowercase without accents, so "Pano" matches "Paño". */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[^\x00-\x7f]/g, '')
    .toLowerCase()
}

/** Choose the result row(s) matching the case's title keywords, year, and decision preference. */
export function pick(rows: SearchRow[], c: Pick<Case, 'match' | 'year'>): SearchRow[] {
  const keys = (c.match ?? []).map(fold)
  let hits = keys.length > 0 ? rows.filter((r) => keys.some((k) => fold(r.title).includes(k))) : rows
  if (c.year !== undefined && c.year !== '') {
    const yearStr = String(c.year)
    const byYear = hits.filter((r) => r.date.includes(yearStr))
    if (byYear.length > 0) hits = byYear
  }
  // Prefer the main decision over later resolutions on the same case.
  const main = hits.filter((r) => !r.ref.toLowerCase().includes('resolution'))
  if (main.length > 0) hits = main
  return hits
}
