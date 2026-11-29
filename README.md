# CDAsia Case Downloader

A desktop tool for law students: paste the part of the course syllabus you need, check the case list
it finds, and it downloads every case from [CDAsia](https://cdasiaonline.com) (the Philippine
jurisprudence database), **with all separate opinions**, into a folder ready for writing digests.

Built with TypeScript, Electron, and Svelte 5. (The original Python version is kept as-is and
unmaintained in [python/](python/).)

![Reviewing the case list generated from a syllabus](docs/screenshots/gui-review.png)

## Why

A typical syllabus section lists 15–20 Supreme Court cases by citation (`156 SCRA 549`) or docket number
(`G.R. No. 104732`), often with typos. Fetching each one by hand means a search, picking the right
result among decisions on the same page, ticking every concurring and dissenting opinion, and renaming the
PDF. This tool does it in one pass, and says exactly why a case couldn't be found when it can't.

## Features

- **Syllabus in, PDFs out.** Pasted syllabus text is parsed into a case list: citations, G.R. Nos., the
  professor's notes, and words to recognise the right result. Lines it had to guess at are flagged.
- **Review before downloading.** The list opens in an editor in the desktop app so typos in the syllabus
  get fixed first, with live YAML validation.
- **All separate opinions included** in each PDF, verified before saving.
- **Resumable and safe to rerun.** Finished cases are skipped; a pause between cases keeps the load on
  the site low.
- **Clear failure reasons** in `report.csv`: what CDAsia returned, no results, timeout, or ambiguous match.
- **One folder per syllabus section**, with the PDFs, the syllabus, and a prompt + style sample for
  writing the digests with an AI assistant.
- **Cross-platform desktop GUI and plain CLI** over the same TypeScript engine (macOS and Windows).

![A real download run](docs/screenshots/gui-log.png)

## Requirements

- **CDAsia access through your institution.** The tool uses your own login; it doesn't bypass anything.
  It defaults to the OpenAthens proxy it was built for; see [Configuration](#configuration) for others.
- **Node.js 22+** and npm (Electron bundles its own Chromium, so no separate browser or Python setup is needed).

## Setup

```sh
git clone <this repo> && cd <repo>
npm install
```

## Usage

### Desktop app

```sh
npm start
```

1. **Syllabus.** Paste the part of the syllabus you need into a `.md` file. Files in `syllabi/` show up in
   the dropdown (try `example-consti-art7-sec16to17.md`); anywhere else, choose **Browse for a file...**.
2. **Folder.** Choose where to create the section folder and name it.
3. **Review.** Each line with a citation or G.R. No. becomes a case, the text in parentheses becomes its
   `note`, and headings stay as `#` comments. Fix what the syllabus got wrong and check lines marked
   `# CHECK:`. Compare `syllabi/example-consti-art7-sec16to17.reviewed.yaml` for a list after review.
4. **Download.** A CDAsia browser window opens. If you're not logged in, sign in (e.g. through OpenAthens /
   school SSO) in that window; the tool continues once the CDAsia search page appears. The session is kept
   in Electron's `userData` (`persist:cdasia`), so this is usually needed only once.

Rerunning into the same folder reuses your reviewed list and skips cases already downloaded.

### CLI mode

Without opening the GUI window (the CDAsia browser window still appears for login and downloading):

```sh
npm run cli -- --syllabus syllabi/example-consti-art7-sec16to17.md --dest ~/Downloads/x --only Flores
```

Options:
- `--dest <folder>` — section folder to fill (created if missing; required for CLI mode)
- `--syllabus <file.md>` — syllabus `.md`; copied into the folder and parsed if `<dest>/cases.yaml` doesn't exist
- `--cases <file.yaml>` — explicit case list YAML (overrides `<dest>/cases.yaml` and `--syllabus` parsing)
- `--only <text>` — only cases whose name contains `<text>` (case-insensitive)

### Windows notes

- Run `npm install` and `npm start` from PowerShell, Command Prompt, or Git Bash with Node.js 22+ installed.
- In PowerShell, quote paths containing spaces and use `--%` or explicit quoting when passing CLI flags after `--`:
  ```powershell
  npm run cli -- --syllabus syllabi/example-consti-art7-sec16to17.md --dest "$HOME\Downloads\test" --only Flores
  ```
- Electron stores the persistent `persist:cdasia` session and `settings.json` under `%APPDATA%\cdasia-case-downloader\` (macOS: `~/Library/Application Support/cdasia-case-downloader/`).
- Packaged builds (`npm run dist`) are unsigned, so macOS Gatekeeper or Windows SmartScreen will show a warning on first launch (on macOS: right-click → Open; on Windows: More info → Run anyway).

### What you get

```
<section folder>/
  cases/          01 - Government v. Springer.pdf, ... (numbered in syllabus order, with opinions)
  digests/        empty, for your digests
  cases.yaml      the reviewed case list
  syllabus.md     the syllabus you gave it
  PROMPT.md, SAMPLE-DIGEST-STYLE-TO-FOLLOW.md   from templates/, for writing the digests
  report.csv      per case: status, matched title, G.R. No., date, opinions included, the prof's note
```

### Writing the digests

Open the section folder in an AI assistant (e.g. Claude) and ask it to follow `PROMPT.md`: it reads the
PDFs, the syllabus and the style sample, and writes into `digests/`. Edit `templates/` to change the
default for future folders, or a section's own copy to change just that one.

### The case list format

| key | |
| --- | --- |
| `name` | used for the file name and report |
| `citation` | e.g. `156 SCRA 549`, `50 Phil 259`; searched first |
| `gr` | G.R. No., e.g. `104732`, `L-17169`; searched if the citation finds nothing |
| `match` | words (any one) that must appear in CDAsia's result title |
| `year` | preferred when several results match |
| `note` | free text, copied into the report |

## When a case can't be found

The run never stops on a missing case; `report.csv` says why:
- **no result title matched `match`; CDAsia returned: …**: CDAsia has something for that citation, but
  not with that title. If one of the listed titles is right, fix `match` and download again.
- **CDAsia has no results for the citation or G.R. No.**: usually a typo in the syllabus; otherwise the
  case isn't on CDAsia (try the SC E-Library or LawPhil).
- **search timed out**: the site was slow or the login expired; rerun.
- **check: N matches, took first**: downloaded, but open the PDF to confirm it's the right case.

## Configuration

| | |
| --- | --- |
| `CDASIA_URL` env var | CDAsia base URL. Default: the OpenAthens proxy it was built with (`https://cdasiaonline-com.ap2.proxy.openathens.net`). Use your institution's proxy URL, or `https://cdasiaonline.com` for direct access. |
| `DELAY_S` in `src/main/run.ts` | pause between cases (default 4 s) |
| `templates/` | the digest prompt and style sample copied into each folder |
| `settings.json` | stored in Electron's `userData` directory to remember the last folder and recent syllabi |

## Troubleshooting

- **Stuck at "Waiting until the CDAsia search page appears"**: finish logging in in the Electron browser
  window (it waits 10 minutes). If login keeps failing, clear Electron's `Partitions/cdasia` folder inside
  the app's `userData` directory and retry.
- **Wrong case downloaded**: delete that PDF, make `match`/`year` more specific or add the `gr`, rerun.
- **Every case fails with an error**: CDAsia probably changed its page layout; the injected selectors in
  `src/core/pageScripts.ts` and `src/main/cdasia.ts` need updating (see [ARCHITECTURE.md](ARCHITECTURE.md)).

## Development

```sh
npm test            # Vitest unit + parser golden tests
npm run typecheck   # TypeScript + svelte-check
npm run build       # typecheck + electron-vite build
npm run dev         # Electron + Vite dev mode with HMR
npm run dist        # build unsigned installer (.dmg / .exe)
```

GitHub Actions workflows are in `.github/workflows/`:
- `ci.yml` runs tests, typecheck, and `electron-vite build` on pushes and pull requests.
- `release.yml` builds macOS (`.dmg`, arm64 + x64) and Windows (`.exe`) installers on manual dispatch or `v*` tags (attaching them to a GitHub Release on tags).

## Project layout

```
src/core/            pure TypeScript (no Electron imports): parser, validation, pick/fold, section/report, paths, pageScripts
src/main/            Electron main process: CDAsia BrowserWindow driver, runner loop, IPC handlers, settings, CLI/GUI entry
src/preload/         typed contextBridge API for the renderer
src/renderer/        Svelte 5 desktop UI
test/                Vitest suite and parser golden fixture
syllabi/             syllabus files; only example-* is tracked, your own stay local
templates/           PROMPT.md and SAMPLE-DIGEST-STYLE-TO-FOLLOW.md, copied into each section folder
docs/                diagrams (Graphviz) and screenshots
python/              frozen original Python version (kept as reference, not maintained)
```

More: [ARCHITECTURE.md](ARCHITECTURE.md) (design, with diagrams) · [PLAN.md](PLAN.md) (status, known
limitations, ideas) · [CHANGELOG.md](CHANGELOG.md) · [CLAUDE.md](CLAUDE.md) (notes for AI coding assistants)

## Disclaimer

Not affiliated with or endorsed by CD Technologies Asia, Inc. or OpenAthens. Use it only with access you
are entitled to, and within your institution's and CDAsia's terms of use. It fetches the cases you list,
one at a time, for personal study. Downloaded cases are not part of this repository.

## License

[MIT](LICENSE)
