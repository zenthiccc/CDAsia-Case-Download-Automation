# Changelog

## 2026-11-29

### TypeScript + Electron + Svelte 5 migration
- Migrated the maintained app to TypeScript, Electron (`electron-vite`), and Svelte 5 for macOS and Windows.
- Moved the original Python implementation (`cdasia_fetch.py`, `syllabus_parser.py`, `gui.py`, `tui.py`, `requirements.txt`) into `python/` as a frozen reference.
- Ported the core logic into pure, Electron-free TypeScript (`src/core/`): syllabus parser (byte-for-byte parity with Python), YAML validator, accent-insensitive `fold`/`pick`, section folder & `report.csv` merge, path resolver, and reusable `pageScripts.ts`.
- Added a Vitest suite (`test/`) with a golden parser fixture plus unit tests for `pick`/`fold`, `validate`, and report merging.
- Built the Electron browser driver (`src/main/cdasia.ts`) with a persistent `persist:cdasia` session in `userData`, plain Chrome User-Agent for OpenAthens/Google SAML SSO, trusted `webContents.sendInputEvent` clicks for MUI controls, and `session.on("will-download")` capture.
- Added structured `RunEvent` streaming + `AbortSignal` cancellation (`src/main/run.ts`), a Svelte 5 desktop UI with system light/dark mode (`src/renderer/`), plain CLI mode (`npm run cli -- ...`), and `electron-builder.yml` for unsigned `.dmg`/`.exe` installers.

## 2026-11-10

### Syllabus parser
- Fixed a crash (GUI did nothing) when a case's citation wrapped onto its own line; the GUI now shows
  parser errors instead of failing silently.
- Rejoins citations split across lines (`G.R. No.` / `227670`, `November 23,` / `2021`, `E-` / `02235`,
  notes whose last line starts uppercase) and drops bare page numbers.
- Recognises `GR 179271` / `G.R. 196596` (no "No.") and lettered docket numbers (`E-02219`).
- Splits lines naming two cases (`A v. B, GR 1; C v. D, GR 2`); `(NEW)` handled like `OPTIONAL:`;
  `See also:` / `Read with` moved from the name to the note.

## 2026-10-31

### GUI
- "Clear" button in the Review cases tab resets the syllabus pick, folder name and case list (the list can be undone with Cmd/Ctrl+Z).

### Public release prep
- CDAsia URL configurable via `CDASIA_URL` (replaces `cdasialink.md`).
- Digest prompt and style sample moved to `templates/`; your own syllabi stay local (only `example-*` tracked).
- Paths shown as `~/…`; "Open folder" and editor font work on Windows/Linux too.
- README rewritten with screenshots; added LICENSE (MIT), ARCHITECTURE.md with Graphviz diagrams, PLAN.md,
  CLAUDE.md, this changelog.

### Syllabus input and review (`731c39a`)
- Give the UIs a syllabus `.md` instead of a yaml; `syllabus_parser.py` generates the case list.
- Review/edit the list before downloading (GUI editor tab; `$EDITOR` in the TUI); guesses marked `# CHECK:`.
- Section folders also get `syllabus.md`, `PROMPT.md`, `SAMPLE-DIGEST-STYLE-TO-FOLLOW.md`; `digest/` → `digests/`.
- Removed the "Only" field from both UIs (`--only` remains on the CLI). Title matching ignores accents.

### Section folders, GUI and TUI (`5df73f4`) — breaking
- Downloads go to a user-named section folder outside the tool (`cases/`, `digest/`, `report.csv`, `cases.yaml`).
- Added `gui.py` (CustomTkinter) and `tui.py` (rich); last choices remembered in `settings.json`.
- Every not-found case gets a reason in `report.csv`; the prof's notes are carried into it; the report
  is merged across runs.
- CLI now requires `--dest`; `--out` and the default `downloads/` folder are gone.

### First version (`e09857a`)
- `cdasia_fetch.py`: CDAsia downloader via Playwright with a persistent OpenAthens login, searching by
  citation / G.R. No. and including all separate opinions.
