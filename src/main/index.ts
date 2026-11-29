import { app, BrowserWindow } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { validate } from '../core/cases'
import { toYaml } from '../core/parser'
import { expandHome } from '../core/section'
import { abortActiveRun, registerIpcHandlers } from './ipc'
import { runDownload } from './run'

interface CliArgs {
  dest?: string
  syllabus?: string
  cases?: string
  only?: string
  help: boolean
}

function parseCliArgs(argv: string[]): CliArgs {
  const out: CliArgs = { help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      out.help = true
    } else if (arg === '--dest' && argv[i + 1]) {
      out.dest = argv[++i]
    } else if (arg.startsWith('--dest=')) {
      out.dest = arg.slice('--dest='.length)
    } else if (arg === '--syllabus' && argv[i + 1]) {
      out.syllabus = argv[++i]
    } else if (arg.startsWith('--syllabus=')) {
      out.syllabus = arg.slice('--syllabus='.length)
    } else if (arg === '--cases' && argv[i + 1]) {
      out.cases = argv[++i]
    } else if (arg.startsWith('--cases=')) {
      out.cases = arg.slice('--cases='.length)
    } else if (arg === '--only' && argv[i + 1]) {
      out.only = argv[++i]
    } else if (arg.startsWith('--only=')) {
      out.only = arg.slice('--only='.length)
    }
  }
  return out
}

function printUsage(): void {
  console.log(`Usage: npm run cli -- --dest <section-folder> [--syllabus <file.md>] [--cases <file.yaml>] [--only <text>]

Options:
  --dest       section folder to fill (created if missing)
  --syllabus   syllabus .md; copied into the folder, and parsed if there's no yaml
  --cases      cases yaml (default: <dest>/cases.yaml, else generated from --syllabus)
  --only       only cases whose name contains this text
  -h, --help   show this help message`)
}

async function runCli(args: CliArgs): Promise<void> {
  if (args.help) {
    printUsage()
    app.exit(0)
    return
  }
  if (!args.dest) {
    console.error('error: --dest is required in CLI mode')
    printUsage()
    app.exit(2)
    return
  }

  const dest = path.resolve(expandHome(args.dest))
  const existingYaml = path.join(dest, 'cases.yaml')
  let casesText: string
  try {
    if (args.cases) {
      casesText = fs.readFileSync(path.resolve(expandHome(args.cases)), 'utf8')
    } else if (fs.existsSync(existingYaml)) {
      casesText = fs.readFileSync(existingYaml, 'utf8')
    } else if (args.syllabus) {
      const sylPath = path.resolve(expandHome(args.syllabus))
      casesText = toYaml(fs.readFileSync(sylPath, 'utf8'), path.basename(sylPath))
    } else {
      console.error('error: give --syllabus or --cases')
      app.exit(2)
      return
    }
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`)
    app.exit(2)
    return
  }

  try {
    validate(casesText)
  } catch (err) {
    console.error(`error: cases yaml: ${err instanceof Error ? err.message : String(err)}`)
    app.exit(2)
    return
  }

  const controller = new AbortController()
  const onSigInt = (): void => {
    controller.abort()
  }
  process.once('SIGINT', onSigInt)
  process.once('SIGTERM', onSigInt)

  try {
    const result = await runDownload({
      dest,
      casesText,
      syllabusPath: args.syllabus ? path.resolve(expandHome(args.syllabus)) : null,
      only: args.only,
      signal: controller.signal,
      onEvent: (ev) => {
        if (ev.type === 'log') {
          console.log(ev.text)
        }
      }
    })
    app.exit(result.exitCode)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    app.exit(1)
  }
}

let mainWindow: BrowserWindow | null = null

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 900,
    height: 840,
    minWidth: 700,
    minHeight: 640,
    title: 'CDAsia Case Downloader',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Prevent dropped files/links from navigating the Svelte UI window away from the app.
  win.webContents.on('will-navigate', (event) => {
    const url = event.url
    if (process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL)) {
      return
    }
    event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  win.on('closed', () => {
    abortActiveRun()
    if (mainWindow === win) mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
}

const cliArgs = parseCliArgs(process.argv.slice(1))
const isCliMode = Boolean(cliArgs.dest || cliArgs.help)

app.whenReady().then(() => {
  if (isCliMode) {
    void runCli(cliArgs)
    return
  }

  registerIpcHandlers(() => mainWindow)
  createMainWindow()

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow()
    }
  })

  app.on('before-quit', () => {
    abortActiveRun()
  })
})

app.on('window-all-closed', () => {
  if (isCliMode) return
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
