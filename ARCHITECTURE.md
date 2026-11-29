# Architecture

How the CDAsia case downloader is put together. For how to *use* it, see [README.md](README.md).

## Overview

![Data flow from syllabus to PDFs](docs/diagrams/overview.svg)

This folder is the **tool**; it never holds downloaded cases. Each run fills a **section folder** the
user names and places anywhere (e.g. `~/Downloads/<section>`).

## Files

![Modules and how they call each other](docs/diagrams/components.svg)

| File | Role |
| --- | --- |
| `src/core/parser.ts` | Pure TS syllabus text → draft YAML (`toYaml`, `parse`, `logicalLines`, `splitCases`, `parseCase`, `matchWords`). Zero Electron imports. |
| `src/core/cases.ts` | YAML text → validated `Case[]` (`validate()` via `yaml`). |
| `src/core/pick.ts` | Accent/case folding (`fold()`) and result ranking (`pick()`). |
| `src/core/section.ts` | Section folder contract (`prepareSection`, `draftCases`, `safeFilename`, `shown`, `report.csv` read/merge/write). |
| `src/core/paths.ts` | Resolves `templates/` and `syllabi/` in dev (repo root) vs packaged builds (`process.resourcesPath`). |
| `src/core/site.ts` | CDAsia base URL (`CDASIA_URL`), search query builder (`searchUrl`), and Chrome User-Agent normaliser (`toChromeUserAgent`). |
| `src/core/abort.ts` | Cancellation primitives (`AbortError`, `abortableSleep`, cancellable `timeout`). |
| `src/core/pageScripts.ts` | Pure JS snippet strings injected into CDAsia web pages (rows, visibility check, dialog state, Select All). Reusable by a future SwiftUI/`WKWebView` shell. |
| `src/main/cdasia.ts` | Electron `BrowserWindow` driver (`CdasiaDriver`: `ensureLoggedIn`, `search`, `downloadCase`). |
| `src/main/run.ts` | Per-case download loop (`runDownload`): emits structured `RunEvent`s, honours `AbortSignal`, `DELAY_S = 4`. |
| `src/main/ipc.ts` | Typed `ipcMain` handlers connecting the Svelte renderer to core helpers, dialogs, settings, and `runDownload`. |
| `src/main/settings.ts` | Persists `{ parent, syllabus, recentSyllabi }` in Electron's `userData/settings.json`. |
| `src/main/index.ts` | App entry point: GUI mode by default, or plain CLI mode when `--dest` / `--help` is passed. |
| `src/preload/index.ts` | `contextBridge` API exposed as `window.api` (typed in `src/preload/index.d.ts`). |
| `src/renderer/src/App.svelte` | Svelte 5 desktop UI (form, Review cases / Log tabs, progress bar, system light/dark mode). |
| `test/` | Vitest suite: golden parser test (`test/fixtures/example-consti-art7-sec16to17.yaml`), `pick`/`fold`, `validate`, report merge. |
| `syllabi/` | Syllabus `.md` files listed in dev mode (any other path can be browsed to). Only `example-*` files are tracked. |
| `templates/` | `PROMPT.md` and `SAMPLE-DIGEST-STYLE-TO-FOLLOW.md`: copied into every section folder (and bundled via `extraResources` when packaged). |
| `docs/diagrams/` | Graphviz sources (`.dot`) for the diagrams here, rendered to `.svg` by `render.sh`. |
| `python/` | Frozen original Python implementation, kept as reference only. |

### Pure core & page-scripts boundary

Everything under `src/core/` is pure TypeScript with **no Electron imports**. Browser DOM interaction is
split cleanly: `src/core/pageScripts.ts` defines the injected JavaScript strings (row extraction,
visibility detection, dialog checkbox counting, button coordinates), while `src/main/cdasia.ts` is the
thin Electron host that executes those strings via `webContents.executeJavaScript`, delivers trusted
clicks via `webContents.sendInputEvent`, and captures files via `session.on("will-download")`. A future
native shell (e.g. SwiftUI + `WKWebView`) can reuse `src/core/` directly.

## Section folder contract

```
<section>/
  cases/NN - <name>.pdf   NN = position in cases.yaml; existing files are skipped on rerun
  digests/                 empty; for the digests PROMPT.md asks for
  cases.yaml               the reviewed list (rewritten on every run from what was downloaded against)
  syllabus.md              copy of the syllabus; also how a rerun recognises "same syllabus"
  PROMPT.md, SAMPLE-DIGEST-STYLE-TO-FOLLOW.md   copied only if missing, so per-section edits survive
  report.csv               one row per case, merged across runs (keyed by file name)
```

`prepareSection()` creates this layout; `draftCases()` decides what YAML to show for review: the folder's
own `cases.yaml` if its `syllabus.md` is identical to the chosen syllabus (keeps earlier edits), else a
fresh parse. Section folders created by the original Python version remain 100% compatible (same file
naming and `report.csv` column order).

## Case list format

A YAML list; one mapping per case:

| key | meaning |
| --- | --- |
| `name` | Used in the PDF file name and the report. Required. |
| `citation` | e.g. `156 SCRA 549`, `50 Phil 259`. Searched first. |
| `gr` | G.R. No., e.g. `104732` or `L-17169`. Searched if the citation finds nothing usable. |
| `match` | Words (any one) that must appear in the CDAsia result title. Compared case- and accent-insensitively. |
| `year` | Preferred among several matching results. |
| `note` | The prof's note; copied to `report.csv` only. |

`validate()` requires a non-empty list, a `name` on each item, and a `citation` or `gr`.

## Syllabus parser (`src/core/parser.ts`)

The syllabus is text copy-pasted from a PDF, so lines are hard-wrapped and formatting is loose.

![How each syllabus line is classified](docs/diagrams/parser.svg)

Rules:

1. **Rejoin wrapped lines.** A line is appended to the previous one when
   - it starts with a citation, G.R. No. or `[year]` (the name wrapped before the citation), or the previous
     line ends mid-citation/name (`G.R.`, `No.`, `v.`, `–`, `&`, `and`); a trailing `-` joins without a
     space (`E-` + `02235`);
   - the previous line is a case ending in `,` and this line looks like the rest of the date/number list
     (starts lowercase/digit, a month, or `E-02142`); or
   - the previous case has an unclosed `(` and this line starts lowercase/punctuation or closes the note
     (`LGUs)`), is not a bullet, and has no citation of its own.

   Lines that are only a page number are dropped.
2. **A case is a line with a citation or G.R. No.** Patterns: `<vol> SCRA|PHIL|O.G. <page>`,
   `G.R. [No(s).] [L-|E-]<n>` (also `GR 179271`), and a bare `<vol> <page> [year]` (reporter missing;
   assumed SCRA and marked `# CHECK:`). Every other line becomes a `#` comment, so headings stay visible
   during review. A line naming two cases (`A v. B, GR 1; C v. D, GR 2`, `… [2004] and C v. D – …`) is
   split at the `;`/`and` when both sides have a citation and the right side has its own `X v. Y`, so
   `… and MR – 219 SCRA 326` stays with its case.
3. **Fields.** `name` = text before the first citation/G.R. (bullets, `OPTIONAL:`/`(NEW)` tags and trailing
   dashes stripped; tags appended as `(OPTIONAL)`/`(NEW)`; lead-ins like `See also:`/`Read with` moved to
   `note`). `note` = the parenthesised text after it. `year` from `[1993]` or a written date. `match` = up
   to four distinctive words from the party names (stop-words such as *People*, *Republic*, *CA*, *Jr*,
   *III* excluded). A case with no name left is marked `# CHECK:` and named after its citation.

Cases cited only by foreign reporter (`418 US 683`), UDK or A.M. number, or `supra` stay as comments.
It copies the syllabus as written, typos included; the review step is where they get fixed.

## Engine (`src/main/cdasia.ts`, `src/main/run.ts`)

`runDownload()` validates the YAML, prepares the section folder, reads any existing `report.csv`, and then
for each case:

![Per-case flow in the engine](docs/diagrams/engine.svg)

1. Skip if the PDF exists (carry its details over from the previous report).
2. Search CDAsia by `citation`, then `gr`, via URL (`/?result=true&citation=…` or `&number=…`). A
   citation search returns every decision on that page, which is why `match` exists.
3. `pick()`: keep results whose title contains a `match` word (`fold()` strips accents), prefer `year`,
   prefer the decision over later resolutions. Several left → take the first, status `check: N matches`.
4. `downloadCase()`: click the row (opens a child `BrowserWindow` caught via `setWindowOpenHandler` +
   `did-create-window`), wait for `[aria-label=download-button]`, and click it using trusted input
   (`webContents.sendInputEvent` — MUI ignores scripted `el.click()` on this button). CDAsia either starts
   the download directly via `session.on("will-download")` → `item.setSavePath()` (no separate opinions) or
   opens a visible *Include Separate Opinions* dialog (checked with `getClientRects().length` and computed
   style because CDAsia keeps a hidden copy of the dialog in the DOM). The driver waits for the opinion
   list to stabilise (3 polls 500 ms apart), clicks `#select-all-cb`, verifies every checkbox is checked,
   and clicks *Add Selected Opinions* via `sendInputEvent`.
5. Record status, sleep `DELAY_S` (4 s, abort-aware) to go easy on the site.

Failures never stop the run; each gets a reason (no title matched + what CDAsia returned / no results /
timeout / no citation). `runDownload()` emits structured `RunEvent` objects (`start`, `log`,
`login-needed`, `logged-in`, `case`, `done`) instead of forcing the GUI to parse stdout, and honours an
`AbortSignal` so Stop immediately cancels downloads and closes the CDAsia windows.

**Login & session.** CDAsia runs in a headed Electron `BrowserWindow` using partition `persist:cdasia`,
stored in Electron's `userData` directory outside the repository. The session User-Agent strips the
`Electron/<ver>` and app tokens so OpenAthens SAML handoffs (e.g. Google or Microsoft SSO) accept the
browser as plain Chrome. `ensureLoggedIn()` checks for `#input-Number` for 15 s, then waits up to 10
minutes for manual login. `BASE` comes from `CDASIA_URL` (default: the OpenAthens proxy the tool was built
with).

## UIs

- **Desktop GUI (`src/renderer/src/App.svelte`)** communicates with `src/main/ipc.ts` through the typed
  `contextBridge` API in `src/preload/index.ts`. The YAML editor validates 400 ms after typing stops;
  Download starts `runDownload()` in the main process and streams `RunEvent` messages back over IPC;
  Stop triggers the `AbortController`; Open folder calls `shell.openPath`. Follows system light/dark mode.
- **CLI mode (`src/main/index.ts`)** activates when `--dest` (or `--help`) is passed (`npm run cli -- ...`).
  It runs Electron without opening the Svelte main window (only the CDAsia window opens for login and
  downloading), prints the `log` events to stdout, and exits with code 1 if any case needs attention.

## Environment

Node.js 22+, TypeScript, Electron (`electron-vite`), Svelte 5, Vitest, `electron-builder`.
Runtime dependencies: `yaml`, `csv-parse`, `csv-stringify`.
Paths shown in UI/logs abbreviate the home directory as `~` (`shown()`).

## Editing the diagrams

The diagrams are Graphviz files in `docs/diagrams/`. Edit a `.dot`, then run `docs/diagrams/render.sh`
(needs `brew install graphviz`) and commit both the `.dot` and the regenerated `.svg`. Keep them in step
with the code: a new module, step in the per-case flow, or parser rule should show up in the diagram too.
