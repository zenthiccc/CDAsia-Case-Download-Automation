import { BrowserWindow, session, type WebContents } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { AbortError, abortableSleep, timeout } from '../core/abort'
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
import { getBase, searchUrl, toChromeUserAgent } from '../core/site'
import type { Driver } from './run'

/** Session partition; lives in Electron's userData, outside the repo. */
export const PARTITION = 'persist:cdasia'

const DEBUG = process.env.CDASIA_DEBUG === '1'
function dbg(msg: string): void {
  if (DEBUG) console.error(`[cdasia] ${msg}`)
}

const windowPrefs: Electron.WebPreferences = {
  partition: PARTITION,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  // Keep CDAsia's timers and rendering running when the window is behind other windows.
  backgroundThrottling: false
}

async function safeEval<T>(wc: WebContents, code: string): Promise<T | null> {
  if (wc.isDestroyed()) return null
  try {
    return (await wc.executeJavaScript(code, true)) as T
  } catch {
    return null
  }
}

/** Poll `fn` every `intervalMs` until it returns a truthy value (returned) or `timeoutMs` passes (null). */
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

/** `promise`, or null if it hasn't settled after `ms` (rejects with AbortError on abort). */
async function within<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T | null> {
  const t = timeout(ms, signal)
  try {
    const winner = await Promise.race([promise, t.promise])
    return winner === 'timeout' ? null : (winner as T)
  } finally {
    t.cancel()
  }
}

/**
 * Click with trusted input events at viewport coordinates. CDAsia's MUI download and dialog buttons
 * ignore a scripted `el.click()`, so this is used for them.
 */
async function trustedClickAt(wc: WebContents, pt: Point, signal?: AbortSignal): Promise<void> {
  if (wc.isDestroyed()) throw new Error('browser window was closed')
  const x = Math.round(pt.x)
  const y = Math.round(pt.y)
  wc.focus()
  dbg(`click at (${x}, ${y})`)
  wc.sendInputEvent({ type: 'mouseMove', x, y })
  await abortableSleep(50, signal)
  wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  await abortableSleep(50, signal)
  wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
}

function removeQuietly(file: string): void {
  try {
    fs.rmSync(file, { force: true })
  } catch {
    // ignore
  }
}

/** Drives CDAsia in an Electron BrowserWindow. One instance per run. */
export class CdasiaDriver implements Driver {
  private ses: Electron.Session | null = null
  private mainWin: BrowserWindow | null = null
  private docWin: BrowserWindow | null = null
  private readonly base = getBase()

  open(): void {
    const ses = session.fromPartition(PARTITION)
    ses.setUserAgent(toChromeUserAgent(ses.getUserAgent()))
    this.ses = ses

    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      title: 'CDAsia',
      webPreferences: windowPrefs
    })

    // SSO login popups and CDAsia's case document windows open in the same persistent session.
    win.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: { width: 1280, height: 850, webPreferences: windowPrefs }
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

  /** Wait for CDAsia's search box: 15 s if already logged in, else up to 10 min for a manual login. */
  async ensureLoggedIn(signal?: AbortSignal, onLoginNeeded?: () => void): Promise<boolean> {
    const win = this.requireMain()
    const wc = win.webContents

    // SSO redirects can reject the initial load; the polling below decides.
    await win.loadURL(`${this.base}/`).catch(() => {})

    const hasSearchBox = async (): Promise<boolean> => {
      this.requireMain()
      return Boolean(await safeEval<boolean>(wc, HAS_SEARCH_BOX))
    }

    if (await waitFor(hasSearchBox, 15_000, signal)) return false

    onLoginNeeded?.()
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }
    if (!(await waitFor(hasSearchBox, 10 * 60 * 1000, signal))) {
      throw new Error('timed out waiting for CDAsia login')
    }
    return true
  }

  /** Load a search URL and read the result rows; null if neither rows nor "no results" appear in 30 s. */
  async search(query: Record<string, string>, signal?: AbortSignal): Promise<SearchRow[] | null> {
    const win = this.requireMain()
    const wc = win.webContents
    const url = searchUrl(query, this.base)
    dbg(`search ${url}`)

    await win.loadURL(url).catch(() => {})

    const ready = await waitFor(
      async () => {
        this.requireMain()
        return Boolean(await safeEval<boolean>(wc, SEARCH_READY))
      },
      30_000,
      signal
    )
    if (!ready) {
      dbg(`search timed out at ${wc.getURL()}`)
      return null
    }

    await abortableSleep(1000, signal)
    return (await safeEval<SearchRow[]>(wc, READ_ROWS)) ?? []
  }

  /**
   * Open result row `rowIndex` and save its PDF, with all separate opinions, to `destPath`.
   * The PDF is written to `<dest>.part` and renamed only once complete, so an interrupted download
   * never leaves a file that a rerun would skip as "already downloaded".
   */
  async downloadCase(rowIndex: number, destPath: string, signal?: AbortSignal): Promise<string[]> {
    const win = this.requireMain()
    const ses = this.ses
    if (!ses) throw new Error('CDAsia session not initialized')
    if (signal?.aborted) throw new AbortError()

    fs.mkdirSync(path.dirname(destPath), { recursive: true })
    const partPath = `${destPath}.part`
    removeQuietly(partPath)

    const docWin = await this.openRow(win, rowIndex, signal)
    const docWc = docWin.webContents

    let downloadStarted = false
    let activeItem: Electron.DownloadItem | null = null
    let resolveDone!: () => void
    let rejectDone!: (err: Error) => void
    const done = new Promise<void>((resolve, reject) => {
      resolveDone = resolve
      rejectDone = reject
    })
    done.catch(() => {}) // may reject on abort while nothing is awaiting it yet

    const onWillDownload = (_event: Electron.Event, item: Electron.DownloadItem): void => {
      if (downloadStarted) {
        item.cancel() // a second download from a retried click; keep the first
        return
      }
      downloadStarted = true
      activeItem = item
      item.setSavePath(partPath)
      item.once('done', (_e, state) => {
        if (state === 'completed') {
          try {
            fs.renameSync(partPath, destPath)
            resolveDone()
          } catch (err) {
            rejectDone(err instanceof Error ? err : new Error(String(err)))
          }
        } else {
          removeQuietly(partPath)
          rejectDone(new Error(`download ${state}`))
        }
      })
    }
    const onAbort = (): void => {
      try {
        activeItem?.cancel()
      } catch {
        // ignore
      }
      rejectDone(new AbortError())
    }

    ses.on('will-download', onWillDownload)
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const hasBtn = await waitFor(
        async () => {
          if (docWin.isDestroyed()) throw new Error('document window was closed')
          return Boolean(await safeEval<boolean>(docWc, HAS_DOWNLOAD_BUTTON))
        },
        60_000,
        signal
      )
      if (!hasBtn) throw new Error('download button did not appear')
      await abortableSleep(2000, signal)

      const btn = await safeEval<Point | null>(docWc, GET_DOWNLOAD_BUTTON_RECT)
      if (!btn) throw new Error('could not locate download button')
      await trustedClickAt(docWc, btn, signal)

      // CDAsia either downloads at once (no separate opinions) or first shows the
      // "Include Separate Opinions" dialog. Wait for whichever comes first.
      let opinions: string[] = []
      let retried = false
      const clickedAt = Date.now()
      const deadline = clickedAt + 180_000
      while (!downloadStarted && Date.now() < deadline) {
        if (signal?.aborted) throw new AbortError()
        if (docWin.isDestroyed()) throw new Error('document window was closed')

        if (await safeEval<boolean>(docWc, HAS_VISIBLE_DIALOG)) {
          opinions = await this.addAllOpinions(docWc, signal)
          break
        }
        // One retry if neither the dialog nor a download appeared (a click that didn't register).
        if (!retried && Date.now() - clickedAt > 10_000) {
          retried = true
          const again = await safeEval<Point | null>(docWc, GET_DOWNLOAD_BUTTON_RECT)
          if (again) {
            dbg('retrying download button')
            await trustedClickAt(docWc, again, signal)
          }
        }
        await abortableSleep(500, signal)
      }

      const finished = await within(done.then(() => true), Math.max(0, deadline - Date.now()), signal)
      if (!finished) throw new Error(downloadStarted ? 'download timed out' : 'download did not start')
      return opinions
    } finally {
      signal?.removeEventListener('abort', onAbort)
      ses.removeListener('will-download', onWillDownload)
      if (activeItem && (activeItem as Electron.DownloadItem).getState() === 'progressing') {
        ;(activeItem as Electron.DownloadItem).cancel()
      }
      this.closeDocWindow()
    }
  }

  /** Click a result row and return the document window CDAsia opens for it. */
  private async openRow(win: BrowserWindow, rowIndex: number, signal?: AbortSignal): Promise<BrowserWindow> {
    let resolveWin!: (w: BrowserWindow) => void
    const opened = new Promise<BrowserWindow>((resolve) => {
      resolveWin = resolve
    })
    const onCreate = (child: BrowserWindow): void => resolveWin(child)
    win.webContents.on('did-create-window', onCreate)
    try {
      const rowPt = await safeEval<Point | null>(win.webContents, clickRowScript(rowIndex))
      let docWin = await within(opened, 6000, signal)
      if (!docWin && rowPt) {
        await trustedClickAt(win.webContents, rowPt, signal)
        docWin = await within(opened, 15_000, signal)
      }
      if (!docWin || docWin.isDestroyed()) throw new Error('result row did not open a document window')

      this.docWin = docWin
      docWin.on('closed', () => {
        if (this.docWin === docWin) this.docWin = null
      })
      return docWin
    } finally {
      if (!win.isDestroyed()) win.webContents.removeListener('did-create-window', onCreate)
    }
  }

  /** In the separate-opinions dialog: wait for the list to settle, Select All, verify, Add Selected. */
  private async addAllOpinions(docWc: WebContents, signal?: AbortSignal): Promise<string[]> {
    // The opinion list loads after the dialog appears; it counts as settled after 3 equal polls.
    let last = -1
    let stable = 0
    for (let i = 0; i < 40; i++) {
      const n = (await safeEval<number>(docWc, GET_DIALOG_CHECKBOX_COUNT)) ?? 0
      stable = n === last && n > 1 ? stable + 1 : 0
      if (stable >= 3) break
      last = n
      await abortableSleep(500, signal)
    }
    const opinions = (await safeEval<string[]>(docWc, READ_DIALOG_OPINIONS)) ?? []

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

    const add = await safeEval<Point | null>(docWc, GET_ADD_OPINIONS_BUTTON_RECT)
    if (!add) throw new Error('could not find Add Selected Opinions button')
    await trustedClickAt(docWc, add, signal)
    return opinions
  }

  closeDocWindow(): void {
    if (this.docWin && !this.docWin.isDestroyed()) this.docWin.close()
    this.docWin = null
  }

  close(): void {
    this.closeDocWindow()
    if (this.mainWin && !this.mainWin.isDestroyed()) this.mainWin.close()
    this.mainWin = null
  }
}
