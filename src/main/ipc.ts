import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { validate } from '../core/cases'
import { toYaml } from '../core/parser'
import { getAppPaths } from '../core/paths'
import { draftCases, expandHome, safeFilename, shown } from '../core/section'
import { runDownload, type RunEvent } from './run'
import { loadSettings, saveSettings } from './settings'

export interface SyllabusEntry {
  name: string
  path: string
}

let activeController: AbortController | null = null

export function abortActiveRun(): void {
  if (activeController) {
    activeController.abort()
    activeController = null
  }
}

function buildSyllabiList(): SyllabusEntry[] {
  const paths = getAppPaths()
  const settings = loadSettings()
  const seen = new Set<string>()
  const entries: SyllabusEntry[] = []

  const add = (filePath: string): void => {
    const resolved = path.resolve(filePath)
    if (seen.has(resolved) || !fs.existsSync(resolved)) return
    seen.add(resolved)
    entries.push({ name: path.basename(resolved), path: resolved })
  }

  if (paths.syllabiDir && fs.existsSync(paths.syllabiDir)) {
    const files = fs
      .readdirSync(paths.syllabiDir)
      .filter((f) => f.endsWith('.md'))
      .sort()
    for (const f of files) {
      add(path.join(paths.syllabiDir, f))
    }
  }

  for (const p of [settings.syllabus, ...(settings.recentSyllabi ?? [])]) {
    if (p) add(p)
  }

  // Disambiguate duplicate basenames (e.g. two syllabus.md files from different folders).
  const counts = new Map<string, number>()
  for (const e of entries) {
    counts.set(e.name, (counts.get(e.name) ?? 0) + 1)
  }
  return entries.map((e) =>
    (counts.get(e.name) ?? 0) > 1
      ? { ...e, name: `${e.name} (${path.basename(path.dirname(e.path))})` }
      : e
  )
}

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle('app:init', () => {
    const paths = getAppPaths()
    const settings = loadSettings()
    return {
      isPackaged: paths.isPackaged,
      defaultParent: settings.parent || paths.defaultParentDir,
      lastSyllabus: settings.syllabus || null,
      syllabi: buildSyllabiList()
    }
  })

  ipcMain.handle('syllabi:list', () => buildSyllabiList())

  ipcMain.handle(
    'cases:draft',
    (_event, syllabusPath: string, dest?: string | null) => {
      try {
        const res = draftCases(syllabusPath, dest)
        return { ok: true as const, ...res }
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        return { ok: false as const, error: msg }
      }
    }
  )

  ipcMain.handle('cases:regenerate', (_event, syllabusPath: string) => {
    try {
      const resolved = path.resolve(expandHome(syllabusPath))
      const text = fs.readFileSync(resolved, 'utf8')
      return { ok: true as const, text: toYaml(text, path.basename(resolved)) }
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      return { ok: false as const, error: msg }
    }
  })

  ipcMain.handle('cases:validate', (_event, text: string) => {
    try {
      const cases = validate(text)
      const checks = (text.match(/# CHECK:/g) ?? []).length
      return { ok: true as const, count: cases.length, checks }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false as const, error: msg }
    }
  })

  ipcMain.handle('section:preview', (_event, parentDir: string, folderName: string) => {
    const clean = safeFilename(folderName)
    if (!clean || !parentDir.trim()) {
      return { dest: null, shown: null }
    }
    const resolvedParent = path.resolve(expandHome(parentDir.trim()))
    const dest = path.join(resolvedParent, clean)
    return { dest, shown: shown(dest), parentExists: fs.existsSync(resolvedParent) }
  })

  ipcMain.handle('section:defaultName', (_event, syllabusPath: string) => {
    const parsed = path.parse(syllabusPath)
    return safeFilename(parsed.name)
  })

  ipcMain.handle('dialog:pickFile', async () => {
    const win = getMainWindow()
    const paths = getAppPaths()
    const defaultPath = paths.syllabiDir && fs.existsSync(paths.syllabiDir) ? paths.syllabiDir : undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Syllabus',
      defaultPath,
      properties: ['openFile'],
      filters: [
        { name: 'Markdown / text', extensions: ['md', 'txt'] },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) return null
    const filePath = res.filePaths[0]
    saveSettings({ syllabus: filePath })
    return { name: path.basename(filePath), path: filePath }
  })

  ipcMain.handle('dialog:pickFolder', async (_event, currentParent?: string) => {
    const win = getMainWindow()
    const defaultPath = currentParent ? path.resolve(expandHome(currentParent)) : undefined
    const opts: Electron.OpenDialogOptions = {
      title: 'Create the section folder in',
      defaultPath: defaultPath && fs.existsSync(defaultPath) ? defaultPath : undefined,
      properties: ['openDirectory', 'createDirectory']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })

  ipcMain.handle('folder:open', async (_event, targetPath: string) => {
    const resolved = path.resolve(expandHome(targetPath))
    const toOpen = fs.existsSync(resolved) ? resolved : path.dirname(resolved)
    if (fs.existsSync(toOpen)) {
      await shell.openPath(toOpen)
    }
  })

  ipcMain.handle(
    'run:start',
    async (
      _event,
      payload: { dest: string; casesText: string; syllabusPath?: string | null; only?: string }
    ) => {
      if (activeController) {
        return { ok: false as const, error: 'A download is already running' }
      }

      const resolvedDest = path.resolve(expandHome(payload.dest))
      const parentDir = path.dirname(resolvedDest)
      if (!fs.existsSync(parentDir) || !fs.statSync(parentDir).isDirectory()) {
        return { ok: false as const, error: `Folder not found: ${parentDir}` }
      }

      try {
        validate(payload.casesText)
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? err.message : String(err) }
      }

      saveSettings({
        parent: parentDir,
        ...(payload.syllabusPath ? { syllabus: payload.syllabusPath } : {})
      })

      const controller = new AbortController()
      activeController = controller

      const sendEvent = (ev: RunEvent): void => {
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('run:event', ev)
        }
      }

      // Run in background relative to invoke so the IPC call returns immediately.
      void runDownload({
        dest: resolvedDest,
        casesText: payload.casesText,
        syllabusPath: payload.syllabusPath,
        only: payload.only,
        signal: controller.signal,
        onEvent: sendEvent
      })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err)
          sendEvent({ type: 'log', text: `Error: ${msg}`, level: 'bad' })
          sendEvent({
            type: 'done',
            okCount: 0,
            badCount: 1,
            reportPath: path.join(resolvedDest, 'report.csv'),
            aborted: false,
            exitCode: 1
          })
        })
        .finally(() => {
          if (activeController === controller) {
            activeController = null
          }
        })

      return { ok: true as const }
    }
  )

  ipcMain.handle('run:stop', () => {
    abortActiveRun()
    return true
  })
}
