# CDAsia Case Downloader

A desktop app for law students: paste the part of your course syllabus you need, review the case list it
finds, and download every case from [CDAsia](https://cdasiaonline.com) (the Philippine jurisprudence
database), **with all separate opinions**, into a clean folder ready for writing digests.

> **Jump to:** [Install the app (Mac & Windows)](#install-the-app-no-coding-needed) · [How to use](#how-to-use) · [Run from source (Electron & Python)](#setup-from-source-technical-users) · [Troubleshooting](#troubleshooting)

![Reviewing the case list generated from a syllabus](docs/screenshots/gui-review.png)

## Why

A typical syllabus section lists 15–20 Supreme Court cases by citation (`156 SCRA 549`) or docket number
(`G.R. No. 104732`), often with typos. Fetching each one by hand means searching, picking the right result
among decisions on the same page, ticking every concurring and dissenting opinion, and renaming the PDF.
This app does it in one pass, and tells you exactly why a case couldn't be found when it can't.

## Features

- **Syllabus in, PDFs out.** Paste syllabus text into a `.txt` or `.md` file and the app extracts
  citations, G.R. Nos., the professor's notes, and title match words — flagging lines it had to guess at.
- **Review before downloading.** Edit the generated case list in the app with live validation so syllabus
  typos get fixed before anything is fetched.
- **All separate opinions included** in each PDF, verified before saving.
- **Resumable and polite.** Already-downloaded PDFs are skipped on rerun, and a 4-second pause between
  cases keeps the load on CDAsia low.
- **Clear failure reasons** in `report.csv` (what CDAsia returned, no results, timeout, or multiple hits).
- **One folder per section**, including `cases/`, `digests/`, `syllabus.md`, `cases.yaml`, `report.csv`,
  and a digest prompt + style sample.
- **Mac & Windows desktop app** built with TypeScript, Electron, and Svelte 5 (plus a CLI mode for
  terminal users).

![A real download run](docs/screenshots/gui-log.png)

---

## Install the app (no coding needed)

You only need **your own institutional CDAsia access** (the app opens a real browser window for your
school/OpenAthens login — it never asks for or stores your password).

### 1. Download the installer

Open the **Releases** page on GitHub and download the file for your computer:

| Computer | File to download |
| --- | --- |
| **Mac (Apple Silicon — M1, M2, M3, M4)** | `cdasia-case-downloader-<version>-arm64.dmg` |
| **Mac (Intel — older Macs)** | `cdasia-case-downloader-<version>-x64.dmg` |
| **Windows 10 / 11 (64-bit)** | `cdasia-case-downloader-<version>-setup.exe` |

*(Not sure which Mac you have? Click the Apple menu → **About This Mac**. If "Chip" says **Apple M1/M2/M3/M4**, pick `arm64`; if "Processor" says **Intel**, pick `x64`.)*

### 2. Install and open it (first launch)

Because this is a free, open-source student tool without paid Apple/Microsoft code-signing certificates,
macOS and Windows will show a one-time security warning the first time you open it.

#### On macOS
1. Double-click the downloaded `.dmg` file and drag **CDAsia Case Downloader** into your **Applications** folder.
2. Open **Applications** and double-click **CDAsia Case Downloader**.
3. If macOS says the app cannot be verified / is from an unidentified developer:
   - Click **Done** (or **Cancel**).
   - Open **System Settings → Privacy & Security**, scroll down to **Security**, and click **Open Anyway** next to *CDAsia Case Downloader*.
   - Confirm **Open** (enter your Mac password if asked).
   - *(Alternatively, in Terminal: `xattr -cr "/Applications/CDAsia Case Downloader.app"` and open it normally.)*

#### On Windows
1. Double-click the downloaded `...-setup.exe` installer.
2. If **Windows protected your PC** (Microsoft Defender SmartScreen) appears, click **More info**, then click **Run anyway**.
3. Follow the installer prompts; it adds a Start Menu entry and Desktop shortcut.

After this first launch, the app opens normally without warnings.

---

## How to use

1. **Prepare a syllabus file.** Copy the section of your syllabus you want to download and paste it into
   a plain text file saved as `.md` or `.txt` (e.g. using TextEdit in plain-text mode, Notepad, or VS Code).
2. **Pick the syllabus.** In the app's **Syllabus (.md)** dropdown, choose **Browse for a file...** and
   select your file. *(Recently used files stay in the dropdown; when running from source, files in
   `syllabi/` appear automatically.)*
3. **Choose where to save.** Pick a parent folder under **Create in** (e.g. `Downloads`) and check the
   **Folder name** (defaults to your syllabus file name).
4. **Review the case list.** Switch through the **Review cases** editor:
   - Each line with a citation or G.R. No. becomes a case; text in parentheses becomes `note`; headings stay
     as `#` comments.
   - Check any lines marked `# CHECK:` and fix any syllabus typos. Validation updates live as you type.
   - See [syllabi/example-consti-art7-sec16to17.reviewed.yaml](syllabi/example-consti-art7-sec16to17.reviewed.yaml)
     for an example after review.
5. **Click Download.** A CDAsia browser window opens:
   - On your first run, sign in through OpenAthens / your school account in that window. The app waits up
     to 10 minutes and automatically starts downloading once the CDAsia search page appears.
   - Your login session is saved locally, so future runs sign in automatically.
   - You can click **Stop** at any time to abort safely, or **Open folder** to jump straight to your PDFs.

Rerunning into the same folder reuses your reviewed `cases.yaml` and skips cases already downloaded.

### What you get

```
<section folder>/
  cases/          01 - Government v. Springer.pdf, ... (numbered in syllabus order, with opinions)
  digests/        empty, for your digests
  cases.yaml      the reviewed case list
  syllabus.md     copy of the syllabus you gave it
  PROMPT.md, SAMPLE-DIGEST-STYLE-TO-FOLLOW.md   from templates/, for writing digests
  report.csv      per case: status, matched title, G.R. No., date, opinions included, prof's note
```

### Writing the digests

Open the section folder in an AI assistant (e.g. Claude) and ask it to follow `PROMPT.md`: it reads the
PDFs, the syllabus, and the style sample, and writes digests into `digests/`. Edit `templates/` to change
the default for future folders, or edit a section folder's own copy to change just that one.

### Case list format

| Key | Meaning |
| --- | --- |
| `name` | Used for the PDF file name and report (required) |
| `citation` | e.g. `156 SCRA 549`, `50 Phil 259`; searched first |
| `gr` | G.R. No., e.g. `104732`, `L-17169`; searched if the citation finds nothing |
| `match` | Words (any one) that must appear in CDAsia's result title (case- and accent-insensitive) |
| `year` | Preferred when several results match |
| `note` | Free text from the syllabus, copied into `report.csv` |

### When a case can't be found

A missing case never stops the run; `report.csv` records why:
- **no result title matched `match`; CDAsia returned: …** — CDAsia returned results for that citation,
  but none matched your `match` words. If one of the listed titles is right, update `match` and rerun.
- **CDAsia has no results for the citation or G.R. No.** — Usually a typo in the syllabus; otherwise the
  case isn't on CDAsia (try the SC E-Library or LawPhil).
- **search timed out** — CDAsia was slow or the session expired; rerun.
- **check: N matches, took first** — Downloaded, but open the PDF to confirm it's the right decision.

---

## Setup from source (technical users)

### Option A: TypeScript + Electron app (maintained)

**Prerequisites:** [Node.js 22+](https://nodejs.org/) and `npm` (macOS or Windows; Electron bundles its
own Chromium, so no separate browser install is required).

```sh
git clone https://github.com/zenthiccc/CDAsia-Case-Download-Automation.git
cd CDAsia-Case-Download-Automation
npm install
npm start
```

#### CLI mode (no GUI window)

Runs the same Electron browser engine from the terminal (the CDAsia browser window still opens for login
and downloading):

```sh
# macOS / Linux / Git Bash
npm run cli -- --syllabus syllabi/example-consti-art7-sec16to17.md --dest ~/Downloads/test --only Flores
```

```powershell
# Windows PowerShell
npm run cli -- --syllabus syllabi/example-consti-art7-sec16to17.md --dest "$HOME\Downloads\test" --only Flores
```

CLI options:
- `--dest <folder>` — section folder to fill (created if missing; required for CLI mode)
- `--syllabus <file.md>` — syllabus `.md`; copied into the folder and parsed if `<dest>/cases.yaml` doesn't exist
- `--cases <file.yaml>` — explicit case list YAML (overrides `<dest>/cases.yaml` and `--syllabus`)
- `--only <text>` — only download cases whose name contains `<text>` (case-insensitive)

#### Development & build scripts

```sh
npm test            # Vitest unit tests + byte-for-byte parser golden test
npm run typecheck   # TypeScript (node) + svelte-check (renderer)
npm run build       # typecheck + electron-vite build
npm run dev         # Electron + Vite dev mode with hot reload
npm run dist        # build unsigned installer for the current OS
npm run dist:mac    # build unsigned macOS .dmg (arm64 + x64)
npm run dist:win    # build unsigned Windows .exe (NSIS)
```

GitHub Actions workflows live in [.github/workflows/](.github/workflows/):
- [ci.yml](.github/workflows/ci.yml) runs `npm test` and `npm run build` on pushes and pull requests.
- [release.yml](.github/workflows/release.yml) builds macOS `.dmg` (arm64 + x64) and Windows `.exe`
  installers on manual dispatch or `v*` tags (creating/updating a GitHub Release on tags).

---

### Option B: Original Python version (frozen / unmaintained)

The original Python + Playwright + CustomTkinter + rich implementation is preserved in
[python/](python/) as a frozen reference. It is not maintained alongside the TypeScript app, but still runs.

**Prerequisites:** Python 3.10+ (tested on macOS with Homebrew Python 3.13 + `python-tk@3.13`).

```sh
python3 -m venv .venv
.venv/bin/pip install -r python/requirements.txt
.venv/bin/playwright install chromium
```

On macOS with Homebrew Python, install Tk for the GUI: `brew install python-tk@3.13` (matching your
Python version).

```sh
.venv/bin/python python/gui.py     # CustomTkinter desktop app
.venv/bin/python python/tui.py     # rich terminal UI
.venv/bin/python python/cdasia_fetch.py --syllabus syllabi/example-consti-art7-sec16to17.md --dest ~/Downloads/test --only Flores
.venv/bin/python python/syllabus_parser.py syllabi/example-consti-art7-sec16to17.md
```

See [python/README.md](python/README.md) for details.

---

## Configuration & local data

| Setting | Details |
| --- | --- |
| `CDASIA_URL` env var | CDAsia base URL. Defaults to `https://cdasiaonline-com.ap2.proxy.openathens.net`. Set this to your institution's OpenAthens/EZproxy URL, or `https://cdasiaonline.com` for direct access. |
| `DELAY_S` in `src/main/run.ts` | Pause between cases (default `4` seconds). |
| `templates/` | Digest prompt and style sample copied into each new section folder (bundled into `Resources/templates/` in packaged builds). |
| Session & settings (`userData`) | Saved outside the repo:<br>• **macOS:** `~/Library/Application Support/cdasia-case-downloader/`<br>• **Windows:** `%APPDATA%\cdasia-case-downloader\` |

---

## Troubleshooting

- **macOS says the app is damaged or cannot be verified:** See [On macOS](#on-macos) above (use **System Settings → Privacy & Security → Open Anyway**, or `xattr -cr "/Applications/CDAsia Case Downloader.app"`).
- **Windows SmartScreen blocks the installer:** Click **More info → Run anyway**.
- **Stuck at "Log in to CDAsia in the browser window":** Complete your institutional/OpenAthens sign-in in
  the separate CDAsia browser window (it waits up to 10 minutes). If login keeps failing, delete the
  `Partitions/cdasia` folder inside the app's `userData` directory (see table above) and retry.
- **Wrong case downloaded:** Delete that PDF in `cases/`, make `match` or `year` more specific (or add
  `gr`), and rerun.
- **Every case fails with an error:** CDAsia likely changed its page layout; selectors in
  [src/core/pageScripts.ts](src/core/pageScripts.ts) and [src/main/cdasia.ts](src/main/cdasia.ts) need
  updating (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- **`sandbox_extension_issue_file failed` printed in macOS Terminal:** Harmless macOS Chromium warning
  when running `npm start` from a folder inside `~/Desktop/`; the app runs normally.

---

## Project layout

```
src/core/            pure TypeScript (no Electron imports): parser, validation, pick/fold, section/report, paths, pageScripts
src/main/            Electron main process: CDAsia BrowserWindow driver, runner loop, IPC handlers, settings, CLI/GUI entry
src/preload/         typed contextBridge API for the renderer
src/renderer/        Svelte 5 desktop UI
test/                Vitest suite and parser golden fixture
syllabi/             syllabus files; only example-* is tracked, your own stay local
templates/           PROMPT.md and SAMPLE-DIGEST-STYLE-TO-FOLLOW.md, copied into each section folder
docs/                Graphviz diagrams and screenshots
.github/workflows/   CI and cross-platform Release workflows
python/              frozen original Python version (kept as reference, not maintained)
```

More documentation: [ARCHITECTURE.md](ARCHITECTURE.md) (design & diagrams) · [PLAN.md](PLAN.md) (status &
limitations) · [CHANGELOG.md](CHANGELOG.md) · [CLAUDE.md](CLAUDE.md) (notes for AI coding assistants)

## Disclaimer

Not affiliated with or endorsed by CD Technologies Asia, Inc. or OpenAthens. Use it only with access you
are entitled to, and within your institution's and CDAsia's terms of use. It fetches the cases you list,
one at a time, for personal study. Downloaded cases are not part of this repository.

## License

[MIT](LICENSE)
