import { BrowserWindow, session, type WebContents } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  clickRowScript,
  GET_ADD_OPINIONS_BUTTON_RECT,
  GET_DIALOG_CHECKBOX_COUNT,
  GET_DIALOG_CHECKBOX_COUNTS,
  GET_DOWNLOAD_BUTTON_RECT,
  HAS_DOWNLOAD_BUTTON,
  HAS_SEARCH_BOX,
  HAS_VISIBLE_DIALOG,
  READ_DIALOG_OPINIONS,
  READ_ROWS,
  SEARCH_READY,
  SELECT_ALL_OPINIONS,
  type CheckboxCounts,
  type Point,
  type SelectAllResult
} from '../core/pageScripts'
import type { SearchRow } from '../core/pick'

export const BASE = (
  process.env.CDASIA_URL || 'https://cdasiaonline-com.ap2.proxy.openathens.net'
).replace(/\/+$/, '')

export const PARTITION = 'persist:cdasia'

export function searchUrl(query: Record<string, string>): string {
  const params = new URLSearchParams({
    result: 'true',
    ...query,
    library: 'All',
    perPage: '50',
    page: '1',
    sortByReferenceNo: 'default',
    sortByDate: 'default'
  })
  return `${BASE}/?${params.toString()}`
}

export class AbortError extends Error {
  constructor(message = 'Aborted') {
    super(message)
    this.name = 'AbortError'
  }
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new AbortError())
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new AbortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function safeEval<T>(wc: WebContents, code: string): Promise<T | null> {
  if (wc.isDestroyed()) return null
  try {
    return (await wc.executeJavaScript(code, true)) as T
  } catch {
    return null
  }
}

async function waitFor<T>(
  fn: () => Promise<T | null | false | undefined>,
  timeoutMs: number,
  signal?: AbortSignal,
  intervalMs = 500
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new AbortError()
    const val = await fn()
    if (val) return val
    await abortableSleep(Math.min(intervalMs, Math.max(50, deadline - Date.now())), signal)
  }
  return null
}

const DEBUG = process.env.CDASIA_DEBUG === '1'
function dbg(msg: string): void {
  if (DEBUG) console.error(`[cdasia] ${msg}`)
}

/**
 * Send trusted mouse input events at viewport coordinates.
 * Proven necessary for CDAsia's MUI download button and dialog buttons where DOM el.click() is ignored.
 */
async function trustedClickAt(wc: WebContents, pt: Point, signal?: AbortSignal): Promise<void> {
  if (wc.isDestroyed()) throw new Error('Browser window closed')
  const x = Math.round(pt.x)
  const y = Math.round(pt.y)
  wc.focus()
  dbg(`sendInputEvent click at (${x}, ${y})`)
  wc.sendInputEvent({ type: 'mouseMove', x, y })
  await abortableSleep(50, signal)
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await abortableSleep(50, signal)
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
}

export class CdasiaDriver {
  private ses: Electron.Session | null = null
  private mainWin: BrowserWindow | null = null
  private docWin: BrowserWindow | null = null

  open(): void {
    const ses = session.fromPartition(PARTITION)
    // Strip Electron/<ver> and the app name/version (which may contain spaces when packaged)
    // so Google/Microsoft SAML SSO treats this as plain Chrome.
    const chromeUa = ses
      .getUserAgent()
      .replace(/\s+Electron\/[\d.]+/g, '')
      .replace(/(\(KHTML, like Gecko\))\s+.*?(?=\s+Chrome\/)/, '$1')
    ses.setUserAgent(chromeUa)
    this.ses = ses

    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      title: 'CDAsia',
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false
      }
    })

    // Allow SSO login popups and CDAsia case document windows in the same persistent session.
    win.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1280,
        height: 850,
        webPreferences: {
          partition: PARTITION,
          contextIsolation: true,
          nodeIntegration: false
        }
      }
    }))

    win.on('closed', () => {
      if (this.mainWin === win) this.mainWin = null
    })

    this.mainWin = win
  }

  private requireMain(): BrowserWindow {
    if (!this.mainWin || this.mainWin.isDestroyed()) {
      throw new Error('CDAsia browser window was closed')
    }
    return this.mainWin
  }

  async ensureLoggedIn(
    signal?: AbortSignal,
    onLoginNeeded?: () => void
  ): Promise<boolean> {
    const win = this.requireMain()
    const wc = win.webContents

    await win.loadURL(`${BASE}/`).catch(() => {
      // Redirects during OpenAthens SSO can interrupt initial loadURL promise; polling handles it.
    })

    const hasSearchBox = async (): Promise<boolean> => {
      if (!this.mainWin || this.mainWin.isDestroyed()) {
        throw new Error('CDAsia browser window was closed')
      }
      return Boolean(await safeEval<boolean>(wc, HAS_SEARCH_BOX))
    }

    const immediate = await waitFor(hasSearchBox, 15_000, signal, 500)
    if (immediate) return false

    onLoginNeeded?.()
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }

    const loggedIn = await waitFor(hasSearchBox, 10 * 60 * 1000, signal, 500)
    if (!loggedIn) {
      throw new Error('Timed out waiting for CDAsia login')
    }
    return true
  }

  async search(query: Record<string, string>, signal?: AbortSignal): Promise<SearchRow[] | null> {
    const win = this.requireMain()
    const wc = win.webContents
    const url = searchUrl(query)
    dbg(`search: ${url}`)

    await win.loadURL(url).catch((err) => {
      dbg(`search loadURL err: ${err instanceof Error ? err.message : String(err)}`)
    })

    const ready = await waitFor(
      async () => {
        if (!this.mainWin || this.mainWin.isDestroyed()) {
          throw new Error('CDAsia browser window was closed')
        }
        return Boolean(await safeEval<boolean>(wc, SEARCH_READY))
      },
      30_000,
      signal,
      500
    )
    if (!ready) {
      dbg(`search timed out; current URL: ${wc.getURL()}`)
      return null
    }

    await abortableSleep(1000, signal)
    const rows = await safeEval<SearchRow[]>(wc, READ_ROWS)
    dbg(`search found ${(rows ?? []).length} rows`)
    return rows ?? []
  }

  async downloadCase(
    rowIndex: number,
    destPath: string,
    signal?: AbortSignal
  ): Promise<string[]> {
    const win = this.requireMain()
    const ses = this.ses
    if (!ses) throw new Error('CDAsia session not initialized')
    if (signal?.aborted) throw new AbortError()

    fs.mkdirSync(path.dirname(destPath), { recursive: true })

    let resolveDocWin!: (w: BrowserWindow) => void
    const docWinPromise = new Promise<BrowserWindow>((resolve) => {
      resolveDocWin = resolve
    })
    const onDidCreate = (childWin: BrowserWindow): void => {
      resolveDocWin(childWin)
    }
    win.webContents.once('did-create-window', onDidCreate)

    const rowRect = await safeEval<Point | null>(win.webContents, clickRowScript(rowIndex))

    let docWin: BrowserWindow | null = await Promise.race([
      docWinPromise,
      abortableSleep(6000, signal).then(() => null)
    ])

    if (!docWin && rowRect) {
      await trustedClickAt(win.webContents, rowRect, signal)
      docWin = await Promise.race([
        docWinPromise,
        abortableSleep(15_000, signal).then(() => null)
      ])
    }

    win.webContents.removeListener('did-create-window', onDidCreate)
    if (!docWin || docWin.isDestroyed()) {
      throw new Error('clicking result row did not open document window')
    }

    this.docWin = docWin
    docWin.on('closed', () => {
      if (this.docWin === docWin) this.docWin = null
    })

    const docWc = docWin.webContents

    try {
      const hasBtn = await waitFor(
        async () => {
          if (docWin!.isDestroyed()) throw new Error('document window was closed')
          return Boolean(await safeEval<boolean>(docWc, HAS_DOWNLOAD_BUTTON))
        },
        60_000,
        signal,
        500
      )
      if (!hasBtn) throw new Error('download button did not appear')

      await abortableSleep(2000, signal)

      let downloadStarted = false
      let activeItem: Electron.DownloadItem | null = null
      let resolveDownloadDone!: () => void
      let rejectDownloadDone!: (err: Error) => void
      const downloadDonePromise = new Promise<void>((resolve, reject) => {
        resolveDownloadDone = resolve
        rejectDownloadDone = reject
      })

      const onAbortDownload = (): void => {
        try {
          activeItem?.cancel()
        } catch {
          // ignore
        }
        rejectDownloadDone(new AbortError())
      }
      signal?.addEventListener('abort', onAbortDownload, { once: true })

      const onWillDownload = (_event: Electron.Event, item: Electron.DownloadItem): void => {
        downloadStarted = true
        activeItem = item
        item.setSavePath(destPath)
        item.once('done', (_e, state) => {
          if (state === 'completed') {
            resolveDownloadDone()
          } else {
            rejectDownloadDone(new Error(`download ended with state: ${state}`))
          }
        })
      }
      ses.on('will-download', onWillDownload)

      try {
        const dlBtnRect = await safeEval<Point | null>(docWc, GET_DOWNLOAD_BUTTON_RECT)
        if (!dlBtnRect) throw new Error('could not locate download button')
        dbg(`clicking download button at (${dlBtnRect.x}, ${dlBtnRect.y})`)
        await trustedClickAt(docWc, dlBtnRect, signal)

        let opinions: string[] = []
        let retried = false
        const clickedAt = Date.now()
        const deadline = Date.now() + 180_000

        while (!downloadStarted && Date.now() < deadline) {
          if (signal?.aborted) throw new AbortError()
          if (docWin.isDestroyed()) throw new Error('document window was closed')

          const hasDialog = await safeEval<boolean>(docWc, HAS_VISIBLE_DIALOG)
          if (hasDialog) {
            dbg('visible Separate Opinions dialog detected')
            // The opinion list loads after the dialog appears; wait until it stops growing.
            let last = -1
            let stable = 0
            for (let attempt = 0; attempt < 40; attempt++) {
              const n = (await safeEval<number>(docWc, GET_DIALOG_CHECKBOX_COUNT)) ?? 0
              stable = n === last && n > 1 ? stable + 1 : 0
              if (stable >= 3) break
              last = n
              await abortableSleep(500, signal)
            }

            opinions = (await safeEval<string[]>(docWc, READ_DIALOG_OPINIONS)) ?? []
            dbg(`opinions found: ${opinions.length}`)

            const sel = await safeEval<SelectAllResult | null>(docWc, SELECT_ALL_OPINIONS)
            await abortableSleep(300, signal)

            let counts = await safeEval<CheckboxCounts>(docWc, GET_DIALOG_CHECKBOX_COUNTS)
            if (counts && counts.checked !== counts.total && sel?.rect) {
              await trustedClickAt(docWc, sel.rect, signal)
              await abortableSleep(300, signal)
              counts = await safeEval<CheckboxCounts>(docWc, GET_DIALOG_CHECKBOX_COUNTS)
            }

            if (!counts || counts.total === 0 || counts.checked !== counts.total) {
              throw new Error('could not select all separate opinions')
            }

            const addBtnRect = await safeEval<Point | null>(docWc, GET_ADD_OPINIONS_BUTTON_RECT)
            if (!addBtnRect) {
              throw new Error('could not find Add Selected Opinions button')
            }
            await trustedClickAt(docWc, addBtnRect, signal)
            break
          }

          if (!retried && Date.now() - clickedAt > 10_000) {
            retried = true
            const retryRect = await safeEval<Point | null>(docWc, GET_DOWNLOAD_BUTTON_RECT)
            if (retryRect) {
              dbg('retrying download button click after 10s')
              await trustedClickAt(docWc, retryRect, signal)
            }
          }

          await abortableSleep(500, signal)
        }

        // Wait for download to start and complete within the 180 s budget.
        await Promise.race([
          downloadDonePromise,
          abortableSleep(180_000, signal).then(() => {
            throw new Error(downloadStarted ? 'download timed out' : 'download did not start')
          })
        ])

        return opinions
      } finally {
        signal?.removeEventListener('abort', onAbortDownload)
        ses.removeListener('will-download', onWillDownload)
      }
    } finally {
      this.closeDocWindow()
    }
  }

  closeDocWindow(): void {
    if (this.docWin && !this.docWin.isDestroyed()) {
      this.docWin.close()
    }
    this.docWin = null
  }

  close(): void {
    this.closeDocWindow()
    if (this.mainWin && !this.mainWin.isDestroyed()) {
      this.mainWin.close()
    }
    this.mainWin = null
  }
}
