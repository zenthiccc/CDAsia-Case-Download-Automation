# Migration plan: TypeScript + Electron

A build plan for moving this tool from Python to TypeScript/Electron, written to be carried out by a
coding agent. It starts from the current `master`. Read [ARCHITECTURE.md](ARCHITECTURE.md) and
[CLAUDE.md](CLAUDE.md) first; their rules (be gentle with CDAsia, no personal paths, never commit session
data or PDFs) still apply.

## Context

The tool is ~980 lines of Python: `cdasia_fetch.py` (Playwright engine + CLI), `syllabus_parser.py`
(syllabus → yaml, `validate`), `gui.py` (CustomTkinter), `tui.py` (rich). It runs only on the Mac,
needs a venv, Playwright's Chromium and Homebrew `python-tk`, and can't be handed to classmates.

The goal is a TypeScript/Electron app that runs on Mac and Windows from source (`npm start`) and can
later be packaged as `.dmg`/`.exe`. The automation and parser should be TypeScript that doesn't depend
on Electron, so a future SwiftUI shell could reuse them.

Decisions already made:
- **The TS version is the one we maintain.** It moves to the repo root.
- **Python is kept but frozen.** It moves into `python/` as the original: it keeps working, but
  isn't maintained or kept in step. It serves as the reference while the parser is ported.
- **UI:** Svelte for the Electron UI.
- **Terminal:** a plain CLI mode only; no port of `tui.py`.
- **Installers:** electron-builder `.dmg`/`.exe` as the last phase, unsigned.

## Phase 0: Baseline and move Python aside

- The parser changes currently uncommitted (`syllabus_parser.py`, `gui.py`, docs, `parser.dot/.svg`)
  are the reference behaviour. Commit them first (`git status` should be clean before starting).
- Create the branch `feat/electron`.
- `git mv cdasia_fetch.py syllabus_parser.py gui.py tui.py requirements.txt python/`.
- In `python/cdasia_fetch.py`, point `TEMPLATES` and `SYLLABI` at `HERE.parent / …`, since they stay at
  the root and both versions use them. `PROFILE` and `SETTINGS` stay next to the Python code.
- Add `python/README.md`: "Original Python version, kept as is and not maintained." Include the run
  commands (`.venv/bin/python python/gui.py`).
- Check that the Python version still runs: the parser CLI on the example syllabus, and the GUI opens.

## Phase 1: Spike to prove Electron can do the CDAsia part (go/no-go)

This is the riskiest assumption, so test it before porting anything. Write a throwaway `spike.ts` that:
1. Opens a `BrowserWindow` with `partition: "persist:cdasia"` at `CDASIA_URL` and waits for
   `#input-Number`; the person running it logs in via OpenAthens by hand.
2. Loads one search URL, reads `tbody tr` cells via `webContents.executeJavaScript`, and clicks a row.
3. Catches the new window (`setWindowOpenHandler` / `did-create-window`), clicks
   `[aria-label=download-button]`, handles the separate-opinions dialog, and saves through
   `session.on("will-download")` → `item.setSavePath()`.

Test it on one case (Flores) into a scratch folder.

**Risks to check:**
- **Login may be refused.** OpenAthens may hand off to a Google or Microsoft SSO that rejects embedded
  browsers. Mitigation: set a plain Chrome user agent (drop `Electron/x`).
- **Scripted clicks may be ignored.** MUI may not react to `el.click()`. Mitigation: trusted input via
  `webContents.sendInputEvent`, or CDP through `webContents.debugger`.

**Fallback if the spike fails:** run `playwright-core` from the Electron main process, driving the
installed Chrome (`channel: "chrome"`). The rest of the plan is unchanged; only `cdasia.ts` differs.

## Layout (repo root)

```
package.json, tsconfig*.json, electron.vite.config.ts, electron-builder.yml
src/core/        pure TS, no Electron imports (the reusable part)
  parser.ts      port of syllabus_parser.py: logicalLines, splitCases, parseCase, matchWords, toYaml
  cases.ts       validate() (yaml lib), Case type
  pick.ts        fold(), pick(): same rules as Python
  section.ts     prepareSection, draftCases, safeFilename, shown, report.csv read/merge/write
  paths.ts       repo root in dev / process.resourcesPath when packaged; templates, syllabi
  pageScripts.ts JS strings injected into CDAsia pages: readRows, dialog state, selectAll, isVisible
src/main/
  index.ts       app entry: GUI mode, or CLI mode when argv has --dest
  cdasia.ts      browser driver: ensureLoggedIn, search, downloadCase (BrowserWindow + pageScripts)
  run.ts         per-case loop (port of main()): emits typed events, honours AbortSignal, DELAY_S = 4
  ipc.ts         handlers: listSyllabi, draftCases, regenerate, validate, pickFile/Folder, run, stop, openFolder
src/preload/index.ts   contextBridge API typed for the renderer
src/renderer/    Svelte 5 app: App.svelte (form, Review/Log tabs, progress), styles
test/            vitest: parser golden, pick, validate, report merge
templates/, syllabi/, docs/      unchanged
python/          frozen original
```

Scaffold with `npm create @quick-start/electron` (svelte-ts template, electron-vite), then move its
files into the root. Dependencies: `yaml`, `csv-parse` + `csv-stringify`; dev: `vitest`,
`electron-builder`.

## Phase 2: Core port (`src/core`)

- **Parser:** translate `python/syllabus_parser.py` regex by regex, keeping names and the explanatory
  comments. Python and JS regex behave differently in places, so watch these:
  - `str.isalpha()` → `/^\p{L}+$/u`
  - `isupper()`/`isdigit()` → explicit checks
  - `re.I` with `[A-Z]` → `/i`
  - `json.dumps(..., ensure_ascii=False)` → `JSON.stringify`
  - The `m.re is OPTIONAL` tag test becomes two explicit matches.
- **Golden test:**
  - Generate `test/fixtures/example-consti-art7-sec16to17.yaml` once from the Python parser.
  - `parser.test.ts` checks that the TS output is identical, byte for byte.
  - While porting, also diff TS against Python for every local `syllabi/*.md` with a throwaway script;
    those syllabi stay gitignored.
  - After that the fixture belongs to the TS version. Future parser fixes change `parser.ts` and update
    the fixture; Python isn't touched.
- **`validate`:** check that the npm `yaml` package matches `yaml.safe_load` on the reviewed example
  (`gr: 104732` int vs `L-17169` string; `match` string → list).
- **`fold`:** `normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase()`.
- **`section.ts`:** same folder contract as ARCHITECTURE.md. The report columns and their order stay
  identical (`no, case, note, status, matched, ref, date, opinions, file`), and merging is keyed by
  `file`, so section folders made by Python keep working.

## Phase 3: Engine (`src/main/cdasia.ts`, `run.ts`)

- Port `search_url`, `ensure_logged_in` (15 s check, then wait up to 10 min), `search` (wait for a row
  or a "no results" text, 30 s), `download_case` (180 s deadline; the opinion list counts as stable after
  3 polls 500 ms apart; *Select All*; verify all boxes are checked; *Add Selected Opinions*).
- `:visible` doesn't exist outside Playwright, so `pageScripts.isVisible` checks `getClientRects().length`
  (the page keeps a hidden copy of the dialog).
- `run.ts` keeps the same status strings and `not found:` reasons, skip-if-exists with report
  carry-over, `--only`, exit code 1 if any case needs attention, and the same `[NN] name: …` log lines.
  It also emits structured events (`{type:"case", i, name, status}`, `login-needed`, `done`), so the GUI
  doesn't parse stdout.
- **Session:** the `persist:cdasia` partition lives in Electron's userData, outside the repo. The first
  run needs one fresh login.
- **CLI mode:** `npm run cli -- --dest ~/Downloads/x --syllabus syllabi/x.md [--cases f] [--only Ocampo]`
  runs Electron with no main window (the CDAsia window still shows for login). It prints the same output
  `cdasia_fetch.py` did.
- `CDASIA_URL` and its default stay as they are.

## Phase 4: Svelte GUI (`src/renderer`)

This is feature parity with `python/gui.py`:
- **Inputs:** a syllabus dropdown built from `syllabi/*.md` plus the last-used one, with "Browse for a
  file...", and "Create in" with *Choose...*.
- **Folder name:** defaults to the syllabus stem, with the path preview (`~/…/ cases · digests · …`).
- **Review tab:** a monospaced yaml `<textarea>`, validated 400 ms after typing stops, showing
  ✓ N cases / ✗ error / the `# CHECK` count. It has *Regenerate from syllabus*, *Clear*, and a
  "Loaded your saved cases.yaml" notice.
- **Download / Stop / Open folder:** Stop aborts the run and closes the CDAsia doc window. Open folder
  uses `shell.openPath`.
- **Log tab:** ok/bad/note colouring, a progress bar, and status text that includes "Log in to CDAsia in
  the browser window".
- **Settings:** `{parent, syllabus}` go in userData `settings.json`.
- Follow the system light/dark mode.

## Phase 5: Docs (TS is the documented version)

- README: rewrite usage for `npm install && npm start`, the CLI, and Windows notes. Add one line
  pointing to `python/` as the unmaintained original. Update the screenshots once the Svelte UI exists.
- ARCHITECTURE.md: rewrite the Files, Engine and UIs sections for the TS modules. Add the page-scripts
  boundary (reusable by a future Swift shell), events instead of stdout, and the session location. The
  parser rules and folder contract carry over unchanged, with only file names updated.
- PLAN.md: the migration under Done, and limitations updated (Windows now supported, tests exist).
- CHANGELOG.md.
- `docs/diagrams/*.dot`: update `components`, `engine` and `overview` to the TS modules, then run
  `render.sh` and commit the svgs.
- CLAUDE.md:
  - Run `npm` instead of `.venv/bin/python`.
  - Fix the parser in `src/core/parser.ts` and update the golden fixture.
  - `python/` is frozen; don't edit it unless asked.
  - Never commit `out/`, `dist/` or `node_modules/`.
- `.gitignore`: add `node_modules/`, `out/`, `dist/`. Keep the Python entries.

## Phase 6: Installers (optional)

- `electron-builder.yml`: mac `dmg` (arm64 + x64) and win `nsis`, with `templates/` as `extraResources`.
- The packaged app has no `syllabi/` folder: the dropdown shows recent files plus Browse.
- `npm run dist`. Unsigned, so Gatekeeper and SmartScreen will warn; document how to open the app
  anyway.
- Windows builds come from a Windows machine or a GitHub Actions `windows-latest` job (optional).

## Verification

1. `npm test`: the parser golden test, `pick`/`fold` cases (Paño, year preference, resolution vs
   decision), validate errors, and report merge.
2. While porting, the throwaway diff script shows TS and Python yaml identical for every local
   syllabus.
3. `npm run typecheck` and `npm run build`.
4. CLI: `npm run cli -- --syllabus syllabi/example-consti-art7-sec16to17.md --dest <scratch> --only Flores`
   logs in, downloads one PDF with its opinions, and writes `report.csv`. Rerun and it says
   `already downloaded, skipping`.
5. GUI (`npm start`): pick the syllabus, edit the yaml (the validation message updates), download a
   one-case run into a scratch folder, Stop mid-run, Open folder.
6. Python still runs from `python/` (parser CLI plus the GUI opening), and a Python-made section folder
   reruns cleanly in the TS app (skips the existing PDFs, report intact).
7. Be gentle with CDAsia: keep `DELAY_S`, use single-case runs only, and never do a full section during
   development.
8. Phase 6: `npm run dist` produces a `.dmg` that opens and downloads one case.
