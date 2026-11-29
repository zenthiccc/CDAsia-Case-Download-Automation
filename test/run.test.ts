import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AbortError } from '../src/core/abort'
import type { SearchRow } from '../src/core/pick'
import { readReport } from '../src/core/section'

vi.mock('../src/main/cdasia', () => ({
  CdasiaDriver: class {}
}))

import { runDownload, type Driver, type RunEvent } from '../src/main/run'

const tmpDirs: string[] = []
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdasia-run-test-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true })
  }
})

describe('runDownload', () => {
  it('downloads matched cases, falls back from citation to gr, writes report, and skips on rerun without opening browser', async () => {
    const root = makeTmpDir()
    const dest = path.join(root, 'sec')
    const casesText = `
- name: Flores v. Drilon
  citation: 999 SCRA 999
  gr: "104732"
  match: [Flores]
  year: 1993
  note: SBMA Chair
`

    const calls: string[] = []
    const driver: Driver = {
      open: () => calls.push('open'),
      ensureLoggedIn: async () => {
        calls.push('login')
        return false
      },
      search: async (q) => {
        calls.push(`search:${JSON.stringify(q)}`)
        if (q.citation) return []
        return [{ index: 0, ref: 'G.R. No. 104732', title: 'Flores v. Drilon', date: 'June 22, 1993' }]
      },
      downloadCase: async (_idx, destPath) => {
        calls.push('download')
        fs.writeFileSync(destPath, '%PDF-1.4\n', 'utf8')
        return ['Opinion A', 'Opinion B']
      },
      close: () => calls.push('close')
    }

    const events: RunEvent[] = []
    const res = await runDownload({
      dest,
      casesText,
      driver,
      delayMs: 0,
      onEvent: (e) => events.push(e)
    })

    expect(res.exitCode).toBe(0)
    expect(res.okCount).toBe(1)
    expect(res.badCount).toBe(0)
    expect(calls).toEqual([
      'open',
      'login',
      'search:{"citation":"999 SCRA 999"}',
      'search:{"number":"104732"}',
      'download',
      'close'
    ])
    expect(events.some((e) => e.type === 'case' && e.status === 'ok')).toBe(true)

    // Rerun: PDF exists, so browser must not even open and previous metadata carries over
    const rerunCalls: string[] = []
    const rerunDriver: Driver = {
      open: () => rerunCalls.push('open'),
      ensureLoggedIn: async () => false,
      search: async () => [],
      downloadCase: async () => [],
      close: () => rerunCalls.push('close')
    }
    const rerun = await runDownload({ dest, casesText, driver: rerunDriver, delayMs: 0 })
    expect(rerun.exitCode).toBe(0)
    expect(rerunCalls).toEqual([])

    const report = readReport(path.join(dest, 'report.csv'))
    const row = report['01 - Flores v. Drilon.pdf']
    expect(row.status).toBe('skipped (exists)')
    expect(row.ref).toBe('G.R. No. 104732')
    expect(row.opinions).toBe('Opinion A; Opinion B')
  })

  it('records clear failure reasons (no match, timeout, no results) and returns exitCode 1', async () => {
    const root = makeTmpDir()
    const dest = path.join(root, 'sec')
    const casesText = `
- name: Wrong Title Case
  gr: "1"
  match: [Expected]
- name: Timeout Case
  gr: "2"
  match: [Timeout]
- name: Missing Case
  gr: "3"
  match: [Missing]
- name: Multi Match Case
  gr: "4"
  match: [Multi]
`
    const driver: Driver = {
      open: () => {},
      ensureLoggedIn: async () => false,
      search: async (q): Promise<SearchRow[] | null> => {
        if (q.number === '1') return [{ index: 0, ref: 'G.R. No. 1', title: 'Other v. Party', date: '2000' }]
        if (q.number === '2') return null
        if (q.number === '3') return []
        return [
          { index: 0, ref: 'G.R. No. 4', title: 'Multi Case One', date: '2001' },
          { index: 1, ref: 'G.R. No. 4', title: 'Multi Case Two', date: '2001' }
        ]
      },
      downloadCase: async (_idx, destPath) => {
        fs.writeFileSync(destPath, '%PDF-1.4\n', 'utf8')
        return []
      },
      close: () => {}
    }

    const res = await runDownload({ dest, casesText, driver, delayMs: 0 })
    expect(res.exitCode).toBe(1)
    expect(res.okCount).toBe(1)
    expect(res.badCount).toBe(3)

    const report = readReport(path.join(dest, 'report.csv'))
    expect(report['01 - Wrong Title Case.pdf'].status).toContain('no result title matched')
    expect(report['01 - Wrong Title Case.pdf'].status).toContain('Other v. Party')
    expect(report['02 - Timeout Case.pdf'].status).toContain('search timed out')
    expect(report['03 - Missing Case.pdf'].status).toContain('CDAsia has no results')
    expect(report['04 - Multi Match Case.pdf'].status).toBe('check: 2 matches, took first; ok')
  })

  it('aborts cleanly on AbortSignal, closes driver, and keeps partial report', async () => {
    const root = makeTmpDir()
    const dest = path.join(root, 'sec')
    const casesText = `
- name: Case One
  gr: "1"
  match: [One]
- name: Case Two
  gr: "2"
  match: [Two]
`
    const ac = new AbortController()
    let closed = false
    const driver: Driver = {
      open: () => {},
      ensureLoggedIn: async () => false,
      search: async (q) => [{ index: 0, ref: `G.R. No. ${q.number}`, title: q.number === '1' ? 'Case One' : 'Case Two', date: '2020' }],
      downloadCase: async (_idx, destPath) => {
        if (destPath.includes('Case Two')) {
          ac.abort()
          throw new AbortError()
        }
        fs.writeFileSync(destPath, '%PDF-1.4\n', 'utf8')
        return []
      },
      close: () => {
        closed = true
      }
    }

    const res = await runDownload({ dest, casesText, driver, delayMs: 0, signal: ac.signal })
    expect(res.aborted).toBe(true)
    expect(res.exitCode).toBe(130)
    expect(closed).toBe(true)
    const report = readReport(path.join(dest, 'report.csv'))
    expect(report['01 - Case One.pdf'].status).toBe('ok')
    expect(report['02 - Case Two.pdf']).toBeUndefined()
  })
})
