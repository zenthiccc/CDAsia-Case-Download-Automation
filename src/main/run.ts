import * as fs from 'node:fs'
import * as path from 'node:path'
import { validate, type Case } from '../core/cases'
import { pick } from '../core/pick'
import {
  prepareSection,
  readReport,
  safeFilename,
  shown,
  writeReport,
  type ReportRow
} from '../core/section'
import { AbortError, abortableSleep, CdasiaDriver } from './cdasia'

export const DELAY_S = 4

export type LogLevel = 'info' | 'ok' | 'bad' | 'note'

export type RunEvent =
  | { type: 'start'; dest: string; total: number }
  | { type: 'log'; text: string; level: LogLevel }
  | { type: 'login-needed' }
  | { type: 'logged-in' }
  | {
      type: 'case'
      i: number
      done: number
      total: number
      name: string
      status: string
    }
  | {
      type: 'done'
      okCount: number
      badCount: number
      reportPath: string
      aborted: boolean
      exitCode: number
    }

export interface RunOptions {
  dest: string
  casesText: string
  syllabusPath?: string | null
  only?: string
  signal?: AbortSignal
  onEvent?: (event: RunEvent) => void
}

export interface RunResult {
  dest: string
  reportPath: string
  okCount: number
  badCount: number
  aborted: boolean
  exitCode: number
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export async function runDownload(options: RunOptions): Promise<RunResult> {
  const { dest, casesText, syllabusPath, only, signal, onEvent } = options
  const emit = (ev: RunEvent): void => onEvent?.(ev)
  const log = (text: string, level: LogLevel = 'info'): void => emit({ type: 'log', text, level })

  const cases: Case[] = validate(casesText)
  const out = prepareSection(dest, casesText, syllabusPath)
  const casesDir = path.join(out, 'cases')
  const reportPath = path.join(out, 'report.csv')

  const matchingCount = only
    ? cases.filter((c) => c.name.toLowerCase().includes(only.toLowerCase())).length
    : cases.length

  emit({ type: 'start', dest: out, total: matchingCount })
  log(`Section folder: ${shown(out)}`, 'info')

  const previous = readReport(reportPath)
  const results: ReportRow[] = []
  let doneCount = 0
  let aborted = false

  const driver = new CdasiaDriver()
  const onAbort = (): void => {
    driver.close()
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    driver.open()
    const neededLogin = await driver.ensureLoggedIn(signal, () => {
      emit({ type: 'login-needed' })
      log(
        '\n>>> Please log in to CDAsia in the browser window (OpenAthens / school account).\n' +
          '>>> Waiting until the CDAsia search page appears...',
        'note'
      )
    })
    if (neededLogin) {
      emit({ type: 'logged-in' })
      log('>>> Logged in.\n', 'note')
    }

    for (let idx = 0; idx < cases.length; idx++) {
      if (signal?.aborted) {
        aborted = true
        break
      }
      const i = idx + 1
      const c = cases[idx]
      const name = c.name
      if (only && !name.toLowerCase().includes(only.toLowerCase())) {
        continue
      }

      const nn = pad2(i)
      const file = `${nn} - ${safeFilename(name)}.pdf`
      const destPdf = path.join(casesDir, file)
      const rec: ReportRow = {
        no: i,
        case: name,
        note: c.note ?? '',
        status: '',
        matched: '',
        ref: '',
        date: '',
        opinions: '',
        file
      }

      if (fs.existsSync(destPdf)) {
        const old = previous[file]
        if (old) {
          rec.matched = old.matched
          rec.ref = old.ref
          rec.date = old.date
          rec.opinions = old.opinions
        }
        rec.status = 'skipped (exists)'
        results.push(rec)
        doneCount++
        log(`[${nn}] ${name}: already downloaded, skipping`, 'ok')
        emit({ type: 'case', i, done: doneCount, total: matchingCount, name, status: rec.status })
        continue
      }

      let hits: ReturnType<typeof pick> = []
      const seen: string[] = []
      let timedOut = false

      const queries: Array<[string, string | undefined]> = [
        ['citation', c.citation],
        ['number', c.gr !== undefined ? String(c.gr) : undefined]
      ]

      for (const [field, val] of queries) {
        if (!val) continue
        const rows = await driver.search({ [field]: val }, signal)
        if (rows === null) {
          timedOut = true
          continue
        }
        for (const r of rows.slice(0, 3)) {
          seen.push(`${r.title} (${r.ref}, ${r.date})`)
        }
        hits = pick(rows, c)
        if (hits.length > 0) break
      }

      if (hits.length === 0) {
        if (seen.length > 0) {
          rec.status =
            'not found: no result title matched `match`; CDAsia returned: ' + seen.join('; ')
        } else if (timedOut) {
          rec.status = 'not found: search timed out (site slow, or logged out?) - rerun'
        } else if (!c.citation && c.gr === undefined) {
          rec.status = 'not found: no citation or gr in the yaml'
        } else {
          rec.status =
            'not found: CDAsia has no results for the citation or G.R. No. - download manually'
        }
        results.push(rec)
        doneCount++
        log(`[${nn}] ${name}: ${rec.status}`, 'bad')
        emit({ type: 'case', i, done: doneCount, total: matchingCount, name, status: rec.status })
        continue
      }

      const chosen = hits[0]
      rec.matched = chosen.title
      rec.ref = chosen.ref
      rec.date = chosen.date
      if (hits.length > 1) {
        rec.status = `check: ${hits.length} matches, took first; `
      }

      const prefix = `[${nn}] ${name}: ${chosen.title} (${chosen.ref}, ${chosen.date}) ... `
      try {
        const opinions = await driver.downloadCase(chosen.index, destPdf, signal)
        rec.opinions = opinions.join('; ')
        rec.status += 'ok'
        log(`${prefix}saved (${opinions.length} separate opinion(s) included)`, 'ok')
      } catch (err) {
        if (err instanceof AbortError || signal?.aborted) {
          aborted = true
          break
        }
        const msg = (err instanceof Error ? err.message : String(err)).split(/\r?\n/)[0].slice(0, 200)
        rec.status += `error: ${msg}`
        log(`${prefix}FAILED: ${rec.status}`, 'bad')
      }

      results.push(rec)
      doneCount++
      emit({ type: 'case', i, done: doneCount, total: matchingCount, name, status: rec.status })

      try {
        await abortableSleep(DELAY_S * 1000, signal)
      } catch (err) {
        if (err instanceof AbortError || signal?.aborted) {
          aborted = true
          break
        }
        throw err
      }
    }
  } catch (err) {
    if (err instanceof AbortError || signal?.aborted) {
      aborted = true
    } else {
      throw err
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    driver.close()
    if (results.length > 0 || Object.keys(previous).length > 0) {
      writeReport(reportPath, previous, results)
    }
  }

  const bad = results.filter(
    (r) => !r.status.endsWith('ok') && !r.status.startsWith('skipped')
  )
  const okCount = results.length - bad.length
  const badCount = bad.length
  const exitCode = aborted ? 130 : badCount > 0 ? 1 : 0

  if (aborted) {
    log('\nStopped.', 'note')
  } else {
    log(
      `\nDone. ${okCount} ok/skipped, ${badCount} need attention. Report: ${shown(reportPath)}`,
      badCount > 0 ? 'note' : 'ok'
    )
  }

  emit({ type: 'done', okCount, badCount, reportPath, aborted, exitCode })

  return { dest: out, reportPath, okCount, badCount, aborted, exitCode }
}
