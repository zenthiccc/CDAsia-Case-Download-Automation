import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  draftCases,
  prepareSection,
  readReport,
  REPORT_COLUMNS,
  safeFilename,
  shown,
  writeReport,
  type ReportRow
} from '../src/core/section'

const tmpDirs: string[] = []

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdasia-test-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('section helpers', () => {
  it('sanitizes filenames (including Windows trailing dots) and formats home paths with ~', () => {
    expect(safeFilename('A/B:C*D?"<E>|  ')).toBe('ABCDE')
    expect(safeFilename('Case Inc... ')).toBe('Case Inc')
    expect(shown(path.join(os.homedir(), 'Downloads', 'consti'))).toBe('~/Downloads/consti')
  })

  it('prepares section layout without overwriting existing templates and reuses saved cases.yaml', () => {
    const root = makeTmpDir()
    const templates = path.join(root, 'templates')
    fs.mkdirSync(templates)
    fs.writeFileSync(path.join(templates, 'PROMPT.md'), 'default prompt', 'utf8')
    fs.writeFileSync(path.join(templates, 'SAMPLE-DIGEST-STYLE-TO-FOLLOW.md'), 'sample', 'utf8')

    const syllabus = path.join(root, 'syl.md')
    fs.writeFileSync(syllabus, 'Flores v. Drilon, G.R. No. 104732 [1993]\n', 'utf8')

    const dest = path.join(root, 'sec1')
    const customYaml = '- name: Flores Edited\n  gr: "104732"\n'
    prepareSection(dest, customYaml, syllabus, templates)

    expect(fs.existsSync(path.join(dest, 'cases'))).toBe(true)
    expect(fs.existsSync(path.join(dest, 'digests'))).toBe(true)
    expect(fs.readFileSync(path.join(dest, 'PROMPT.md'), 'utf8')).toBe('default prompt')

    // Tailor PROMPT.md and verify rerun does not overwrite it
    fs.writeFileSync(path.join(dest, 'PROMPT.md'), 'tailored prompt', 'utf8')
    prepareSection(dest, customYaml, syllabus, templates)
    expect(fs.readFileSync(path.join(dest, 'PROMPT.md'), 'utf8')).toBe('tailored prompt')

    // draftCases reuses saved cases.yaml when syllabus matches
    const reuse = draftCases(syllabus, dest)
    expect(reuse.cameFromFolder).toBe(true)
    expect(reuse.text).toBe(customYaml)

    // When syllabus changes, draftCases parses fresh
    fs.writeFileSync(syllabus, 'Ocampo v. Enriquez, G.R. No. 225973 [2016]\n', 'utf8')
    const fresh = draftCases(syllabus, dest)
    expect(fresh.cameFromFolder).toBe(false)
    expect(fresh.text).toContain('Ocampo v. Enriquez')
  })

  it('merges report.csv by file name, preserves column order, and sorts by case number', () => {
    const dir = makeTmpDir()
    const reportPath = path.join(dir, 'report.csv')

    const firstRun: ReportRow[] = [
      {
        no: 2,
        case: 'Case Two',
        note: 'note, with comma',
        status: 'ok',
        matched: 'Case Two',
        ref: 'G.R. No. 2',
        date: '2020',
        opinions: 'Op A; Op B',
        file: '02 - Case Two.pdf'
      },
      {
        no: 1,
        case: 'Case One',
        note: '',
        status: 'not found: timeout',
        matched: '',
        ref: '',
        date: '',
        opinions: '',
        file: '01 - Case One.pdf'
      }
    ]
    writeReport(reportPath, {}, firstRun)

    const header = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/)[0]
    expect(header).toBe(REPORT_COLUMNS.join(','))

    // Second run retries only case 1; case 2 must remain intact
    const prev = readReport(reportPath)
    writeReport(reportPath, prev, [
      {
        no: 1,
        case: 'Case One',
        note: '',
        status: 'ok',
        matched: 'Case One',
        ref: 'G.R. No. 1',
        date: '2019',
        opinions: '',
        file: '01 - Case One.pdf'
      }
    ])

    const merged = readReport(reportPath)
    expect(Object.keys(merged)).toEqual(['01 - Case One.pdf', '02 - Case Two.pdf'])
    expect(merged['01 - Case One.pdf'].status).toBe('ok')
    expect(merged['02 - Case Two.pdf'].opinions).toBe('Op A; Op B')
    expect(merged['02 - Case Two.pdf'].note).toBe('note, with comma')
  })

  it('reads report.csv saved with a UTF-8 BOM (e.g. edited in Excel)', () => {
    const dir = makeTmpDir()
    const reportPath = path.join(dir, 'report.csv')
    fs.writeFileSync(
      reportPath,
      '\uFEFFno,case,note,status,matched,ref,date,opinions,file\n1,Flores,,ok,Flores v. Drilon,G.R. No. 104732,1993,,01 - Flores.pdf\n',
      'utf8'
    )
    const rows = readReport(reportPath)
    expect(rows['01 - Flores.pdf'].no).toBe('1')
    expect(rows['01 - Flores.pdf'].ref).toBe('G.R. No. 104732')
  })
})
