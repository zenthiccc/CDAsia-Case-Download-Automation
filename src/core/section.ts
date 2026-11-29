import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { parse as parseCsv } from 'csv-parse/sync'
import { stringify as stringifyCsv } from 'csv-stringify/sync'
import { toYaml } from './parser'
import { getAppPaths } from './paths'

export const DIGEST_FILES = ['PROMPT.md', 'SAMPLE-DIGEST-STYLE-TO-FOLLOW.md'] as const

export const REPORT_COLUMNS = [
  'no',
  'case',
  'note',
  'status',
  'matched',
  'ref',
  'date',
  'opinions',
  'file'
] as const

export interface ReportRow {
  no: string | number
  case: string
  note: string
  status: string
  matched: string
  ref: string
  date: string
  opinions: string
  file: string
}

export function expandHome(p: string): string {
  if (p === '~') return os.homedir()
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(os.homedir(), p.slice(2))
  }
  return p
}

/** A path for printing, with the home folder shown as ~. */
export function shown(p: string): string {
  const resolved = path.resolve(expandHome(p))
  const home = path.resolve(os.homedir())
  if (resolved === home) return '~'
  const rel = path.relative(home, resolved)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return `~/${rel.split(path.sep).join('/')}`
  }
  return resolved
}

export function safeFilename(s: string): string {
  // Strip Windows/macOS forbidden characters and trailing dots/spaces (invalid on Windows).
  return s.replace(/[\\/:*?"<>|]+/g, '').replace(/[. ]+$/, '').trim()
}

/**
 * Create the section folder layout and write its cases.yaml, syllabus.md and digest files.
 */
export function prepareSection(
  destInput: string,
  casesText: string,
  syllabusPath?: string | null,
  templatesDir = getAppPaths().templatesDir
): string {
  const dest = path.resolve(expandHome(destInput))
  fs.mkdirSync(path.join(dest, 'cases'), { recursive: true })
  fs.mkdirSync(path.join(dest, 'digests'), { recursive: true })
  fs.writeFileSync(path.join(dest, 'cases.yaml'), casesText, 'utf8')

  if (syllabusPath) {
    const src = path.resolve(expandHome(syllabusPath))
    const target = path.join(dest, 'syllabus.md')
    if (src !== target) {
      fs.copyFileSync(src, target)
    }
  }

  for (const name of DIGEST_FILES) {
    const src = path.join(templatesDir, name)
    const target = path.join(dest, name)
    // Don't overwrite: the section's copy may have been tailored.
    if (fs.existsSync(src) && !fs.existsSync(target)) {
      fs.copyFileSync(src, target)
    }
  }

  return dest
}

/**
 * Return the YAML to review for a syllabus: the folder's saved cases.yaml if it was made from
 * this same syllabus (keeps earlier edits), else a fresh parse.
 */
export function draftCases(
  syllabusPath: string,
  destInput?: string | null
): { text: string; cameFromFolder: boolean } {
  const syllabus = path.resolve(expandHome(syllabusPath))
  const text = fs.readFileSync(syllabus, 'utf8')
  if (destInput) {
    const dest = path.resolve(expandHome(destInput))
    const saved = path.join(dest, 'cases.yaml')
    const copy = path.join(dest, 'syllabus.md')
    if (fs.existsSync(saved) && fs.existsSync(copy) && fs.readFileSync(copy, 'utf8') === text) {
      return { text: fs.readFileSync(saved, 'utf8'), cameFromFolder: true }
    }
  }
  return { text: toYaml(text, path.basename(syllabus)), cameFromFolder: false }
}

/** Read an existing report.csv into a map keyed by PDF file name. */
export function readReport(reportPath: string): Record<string, ReportRow> {
  if (!fs.existsSync(reportPath)) return {}
  const content = fs.readFileSync(reportPath, 'utf8')
  if (!content.trim()) return {}
  const rows = parseCsv(content, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    relax_column_count: true
  }) as Record<string, string>[]

  const out: Record<string, ReportRow> = {}
  for (const r of rows) {
    const file = r.file ?? ''
    if (!file) continue
    out[file] = {
      no: r.no ?? '',
      case: r.case ?? '',
      note: r.note ?? '',
      status: r.status ?? '',
      matched: r.matched ?? '',
      ref: r.ref ?? '',
      date: r.date ?? '',
      opinions: r.opinions ?? '',
      file
    }
  }
  return out
}

/**
 * Merge new run results into previous report rows (keyed by `file`), sort by `no`,
 * and write report.csv with the exact column order.
 */
export function mergeReportRows(
  previous: Record<string, ReportRow>,
  results: ReportRow[]
): ReportRow[] {
  const merged: Record<string, ReportRow> = { ...previous }
  for (const r of results) {
    merged[r.file] = r
  }
  return Object.values(merged).sort((a, b) => (Number(a.no) || 0) - (Number(b.no) || 0))
}

export function writeReport(
  reportPath: string,
  previous: Record<string, ReportRow>,
  results: ReportRow[]
): void {
  const rows = mergeReportRows(previous, results)
  const csvText = stringifyCsv(rows, {
    header: true,
    columns: [...REPORT_COLUMNS]
  })
  fs.writeFileSync(reportPath, csvText, 'utf8')
}
