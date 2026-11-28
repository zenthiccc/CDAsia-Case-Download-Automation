# Plan

Where the project stands and what could come next. Design details are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Goal

Stop downloading syllabus cases from CDAsia by hand. Paste the relevant part of the syllabus, check the
case list, and get every case (with all separate opinions) in a named section folder, ready for the
digest step described in `PROMPT.md`.

## Done

- [x] Migrated to TypeScript + Electron + Svelte 5 (cross-platform macOS & Windows; original Python
      frozen in `python/`).
- [x] Pure TypeScript core (`src/core/`) with zero Electron imports and a `pageScripts.ts` boundary
      reusable by a future native shell.
- [x] Vitest automated test suite: byte-for-byte golden parser test, `pick`/`fold`, YAML validation,
      and section/`report.csv` merge tests.
- [x] Engine: persistent `persist:cdasia` login through OpenAthens/Google SSO (plain Chrome UA), search
      by citation then G.R. No., title/year matching, download with all separate opinions (trusted
      `sendInputEvent` clicks for MUI), skip existing files, polite delay, `AbortSignal` cancellation.
- [x] `report.csv` with a reason for every case that isn't downloaded; merged across runs and compatible
      with section folders created by the original Python version.
- [x] Per-run section folders outside the tool folder, named by the user.
- [x] Desktop GUI (Svelte 5, system light/dark mode, live YAML validation, Review/Log tabs, progress bar)
      and plain CLI mode (`npm run cli -- ...`).
- [x] Syllabus `.md` as the input: case list generated automatically, reviewed/edited before download.
- [x] Section folders include `syllabus.md`, `PROMPT.md`, `SAMPLE-DIGEST-STYLE-TO-FOLLOW.md`, `digests/`.
- [x] First section done: Art. VII Secs. 16–17, 19/19 cases (the `example-*` files in `syllabi/`).
- [x] Prepared for publishing: configurable `CDASIA_URL`, `templates/`, local-only syllabi, screenshots,
      MIT license, home paths shown as `~`, `electron-builder.yml` config for unsigned `.dmg`/`.exe` builds.

## Known limitations

- The parser copies syllabus typos (wrong page numbers, misspelled names, missing "SCRA"); they're only
  caught at review time or as "no results" in the report.
- Citation-only cases have no fallback if the citation is wrong; the parser can't look up G.R. Nos.
- Broad `match` words (e.g. *Lim*, *Torres*) can match a different case on the same SCRA page; the report
  flags these as `check: N matches`.
- Headings that start in lowercase can be mis-joined by the parser, and text the PDF copy put out of order
  (the end of a citation a few lines down) stays a comment.
- Cases cited only by A.M./UDK number or a foreign reporter aren't recognised; add them to the yaml by hand.
- Selectors depend on CDAsia's current UI; a site redesign breaks `src/core/pageScripts.ts` / `downloadCase()`.
- Packaged installers (`npm run dist`) are unsigned, so Gatekeeper (macOS) and SmartScreen (Windows) warn
  on first open.

## Ideas (not started)

- In the review step, a "check citations" action that searches each case on CDAsia and shows what it
  would match, before committing to the full download.
- Fill in missing G.R. Nos. from the first successful citation search and save them to `cases.yaml`.
- Kick off the digest step from the UI once downloads finish.
- Retry only failed cases from the report.

## Original approach (2026-10-31)

The first plan was a Python Playwright script with a hand-written `cases.yaml`, built after recording
CDAsia's DOM in a live session (search box, results table, download button, separate-opinions dialog).
Verification was: one case (`--only Flores`), the full list with spot checks (Ang-Angco, Ocampo), then a
rerun to confirm everything is skipped. All three passed. The yaml-by-hand step was later replaced by the
parser, and the app was subsequently ported to TypeScript + Electron + Svelte 5 for cross-platform use
and easier distribution.

Check that the school's CDAsia license allows automated downloads for personal use; the tool runs
slowly and only fetches assigned cases.
