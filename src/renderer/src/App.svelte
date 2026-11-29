<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte'
  import type { LogLevel, RunEvent, SyllabusEntry } from '../../preload/index.d'

  const BROWSE_VALUE = '__browse__'

  interface LogLine {
    text: string
    level: LogLevel
  }

  let syllabi = $state<SyllabusEntry[]>([])
  let selectedSyllabus = $state('')
  let parentDir = $state('')
  let folderName = $state('')
  let previewDest = $state<string | null>(null)
  let previewShown = $state<string | null>(null)

  let yamlText = $state('')
  let checkMessage = $state('Pick your syllabus .md above.')
  let checkState = $state<'muted' | 'ok' | 'bad'>('muted')
  let activeTab = $state<'review' | 'log'>('review')

  let running = $state(false)
  let statusText = $state('Ready')
  let progress = $state(0)
  let logLines = $state<LogLine[]>([])
  let lastRunDest = $state<string | null>(null)

  let editorEl = $state<HTMLTextAreaElement | null>(null)
  let logEl = $state<HTMLDivElement | null>(null)

  let checkTimer: ReturnType<typeof setTimeout> | null = null
  let unsubRun: (() => void) | null = null

  async function updatePreview(): Promise<void> {
    const res = await window.api.previewSection(parentDir, folderName)
    previewDest = res.dest
    previewShown = res.shown
  }

  async function runValidation(prefix = ''): Promise<boolean> {
    if (checkTimer) {
      clearTimeout(checkTimer)
      checkTimer = null
    }
    const res = await window.api.validateCases(yamlText)
    if (!res.ok) {
      checkMessage = `✗ ${res.error}`
      checkState = 'bad'
      return false
    }
    let msg = `${prefix}✓ ${res.count} cases. Check names, citations and match words, edit if needed, then Download.`
    if (res.checks > 0) {
      msg += `  ${res.checks} guess(es) marked #\u00a0CHECK.`
    }
    checkMessage = msg
    checkState = 'ok'
    return true
  }

  function scheduleValidation(): void {
    if (checkTimer) clearTimeout(checkTimer)
    checkTimer = setTimeout(() => {
      void runValidation()
    }, 400)
  }

  async function loadCasesForSyllabus(syllabusPath: string, fresh = false): Promise<void> {
    if (!syllabusPath) return
    await updatePreview()
    const res = fresh
      ? await window.api.regenerateCases(syllabusPath)
      : await window.api.draftCases(syllabusPath, previewDest)

    if (!res.ok) {
      const name = syllabusPath.split(/[\\/]/).pop() ?? syllabusPath
      checkMessage = `✗ Couldn't read ${name}: ${res.error}`
      checkState = 'bad'
      return
    }

    yamlText = res.text
    activeTab = 'review'
    const cameFromFolder = 'cameFromFolder' in res && res.cameFromFolder
    const folderLabel = previewDest ? previewDest.split(/[\\/]/).pop() ?? '' : ''
    const prefix = cameFromFolder ? `Loaded your saved cases.yaml from ${folderLabel}. ` : ''
    await runValidation(prefix)
  }

  async function handleSyllabusChange(event: Event): Promise<void> {
    const selectEl = event.currentTarget as HTMLSelectElement
    const value = selectEl.value
    if (value === BROWSE_VALUE) {
      const picked = await window.api.pickFile()
      if (!picked) {
        selectEl.value = selectedSyllabus
        return
      }
      if (!syllabi.some((s) => s.path === picked.path)) {
        syllabi = [...syllabi, picked]
      }
      selectedSyllabus = picked.path
    } else {
      selectedSyllabus = value
    }

    if (selectedSyllabus) {
      folderName = await window.api.defaultFolderName(selectedSyllabus)
      await updatePreview()
      await loadCasesForSyllabus(selectedSyllabus, false)
    }
  }

  async function handlePickParent(): Promise<void> {
    const picked = await window.api.pickFolder(parentDir)
    if (picked) {
      parentDir = picked
      await updatePreview()
    }
  }

  function handleClear(): void {
    selectedSyllabus = ''
    folderName = ''
    yamlText = ''
    previewDest = null
    previewShown = null
    checkMessage = 'Cleared. Pick a syllabus above, or paste or type cases here.'
    checkState = 'muted'
    editorEl?.focus()
  }

  async function handleDownload(): Promise<void> {
    await updatePreview()
    if (!previewDest) {
      statusText = 'Enter a folder name'
      return
    }
    const valid = await runValidation()
    if (!valid) {
      activeTab = 'review'
      statusText = 'Fix the case list first'
      return
    }

    logLines = []
    progress = 0
    activeTab = 'log'
    statusText = 'Opening browser...'
    running = true
    lastRunDest = previewDest

    const res = await window.api.startRun({
      dest: previewDest,
      casesText: yamlText,
      syllabusPath: selectedSyllabus || null
    })

    if (!res.ok) {
      running = false
      statusText = res.error
      if (res.error.includes('yaml') || res.error.includes('cases')) {
        activeTab = 'review'
      }
    }
  }

  async function handleStop(): Promise<void> {
    if (!running) return
    statusText = 'Stopping...'
    await window.api.stopRun()
  }

  async function handleOpenFolder(): Promise<void> {
    const target = lastRunDest || previewDest || parentDir
    if (target) {
      await window.api.openFolder(target)
    }
  }

  async function appendLog(text: string, level: LogLevel): Promise<void> {
    logLines = [...logLines, { text, level }]
    await tick()
    if (logEl) {
      logEl.scrollTop = logEl.scrollHeight
    }
  }

  function handleRunEvent(ev: RunEvent): void {
    switch (ev.type) {
      case 'start':
        lastRunDest = ev.dest
        progress = 0
        break
      case 'log':
        void appendLog(ev.text, ev.level)
        break
      case 'login-needed':
        statusText = 'Log in to CDAsia in the browser window'
        break
      case 'logged-in':
        statusText = 'Logged in — downloading cases...'
        break
      case 'case':
        progress = ev.total > 0 ? Math.min(ev.done / ev.total, 1) : 1
        statusText = `${ev.done}/${ev.total}  ${ev.name}`
        break
      case 'done':
        running = false
        if (ev.aborted) {
          statusText = 'Stopped'
        } else if (ev.exitCode === 0) {
          progress = 1
          statusText = 'Done. All cases downloaded'
        } else {
          statusText = 'Done. Some cases need attention (see log / report.csv)'
        }
        break
    }
  }

  onMount(async () => {
    unsubRun = window.api.onRunEvent(handleRunEvent)

    const init = await window.api.init()
    parentDir = init.defaultParent
    syllabi = init.syllabi

    const first =
      init.lastSyllabus && syllabi.some((s) => s.path === init.lastSyllabus)
        ? init.lastSyllabus
        : syllabi[0]?.path ?? ''

    if (first) {
      selectedSyllabus = first
      folderName = await window.api.defaultFolderName(first)
      await updatePreview()
      await loadCasesForSyllabus(first, false)
    } else {
      checkMessage = 'Pick your syllabus .md above.'
      checkState = 'muted'
      await updatePreview()
    }
  })

  onDestroy(() => {
    if (checkTimer) clearTimeout(checkTimer)
    unsubRun?.()
  })
</script>

<main class="app">
  <header class="header">
    <h1>CDAsia Case Downloader</h1>
    <p class="subtitle">
      Pick a syllabus, check the cases found in it, then download them (with separate opinions)
      into &lt;folder&gt;/cases.
    </p>
  </header>

  <section class="card">
    <div class="field-grid">
      <label for="syllabus-select">Syllabus (.md)</label>
      <select
        id="syllabus-select"
        class="span-2"
        value={selectedSyllabus}
        onchange={handleSyllabusChange}
        disabled={running}
      >
        {#if !selectedSyllabus}
          <option value="" disabled>Select a syllabus...</option>
        {/if}
        {#each syllabi as item (item.path)}
          <option value={item.path}>{item.name}</option>
        {/each}
        <option value={BROWSE_VALUE}>Browse for a file...</option>
      </select>

      <label for="parent-input">Create in</label>
      <input
        id="parent-input"
        type="text"
        bind:value={parentDir}
        oninput={() => void updatePreview()}
        disabled={running}
      />
      <button type="button" class="btn-outline" onclick={handlePickParent} disabled={running}>
        Choose...
      </button>

      <label for="folder-input">Folder name</label>
      <input
        id="folder-input"
        class="span-2"
        type="text"
        placeholder="e.g. consti-art7-sec16to17"
        bind:value={folderName}
        oninput={() => void updatePreview()}
        disabled={running}
      />
    </div>

    <div class="preview">
      {#if previewShown}
        → {previewShown}/ &nbsp;cases · digests · cases.yaml · syllabus.md · PROMPT.md
      {:else}
        Enter a folder name
      {/if}
    </div>
  </section>

  <section class="action-bar">
    <button type="button" class="btn-primary" onclick={handleDownload} disabled={running}>
      Download
    </button>
    <button type="button" class="btn-danger" onclick={handleStop} disabled={!running}>
      Stop
    </button>
    <button type="button" class="btn-outline" onclick={handleOpenFolder}>Open folder</button>

    <div class="progress-wrap">
      <div class="status-text">{statusText}</div>
      <div class="progress-track" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div class="progress-fill" style:width={`${Math.round(progress * 100)}%`}></div>
      </div>
    </div>
  </section>

  <section class="tabs-card">
    <div class="tab-header" role="tablist">
      <button
        type="button"
        role="tab"
        class="tab-btn"
        class:active={activeTab === 'review'}
        aria-selected={activeTab === 'review'}
        onclick={() => (activeTab = 'review')}
      >
        Review cases
      </button>
      <button
        type="button"
        role="tab"
        class="tab-btn"
        class:active={activeTab === 'log'}
        aria-selected={activeTab === 'log'}
        onclick={() => (activeTab = 'log')}
      >
        Log
      </button>
    </div>

    {#if activeTab === 'review'}
      <div class="tab-body">
        <div class="review-toolbar">
          <div class={`check-label check-${checkState}`}>{checkMessage}</div>
          <div class="toolbar-buttons">
            <button
              type="button"
              class="btn-outline btn-sm"
              disabled={!selectedSyllabus || running}
              onclick={() => void loadCasesForSyllabus(selectedSyllabus, true)}
            >
              Regenerate from syllabus
            </button>
            <button
              type="button"
              class="btn-outline btn-sm"
              disabled={running}
              onclick={handleClear}
            >
              Clear
            </button>
          </div>
        </div>
        <textarea
          bind:this={editorEl}
          class="yaml-editor"
          spellcheck="false"
          bind:value={yamlText}
          oninput={scheduleValidation}
          disabled={running}
        ></textarea>
      </div>
    {:else}
      <div class="tab-body">
        <div bind:this={logEl} class="log-view">
          {#if logLines.length === 0}
            <div class="log-empty">Download output will appear here.</div>
          {:else}
            {#each logLines as line, idx (idx)}
              <div class={`log-line log-${line.level}`}>{line.text}</div>
            {/each}
          {/if}
        </div>
      </div>
    {/if}
  </section>
</main>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 16px;
    gap: 12px;
  }

  .header h1 {
    margin: 0;
    font-size: 21px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .subtitle {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 13px;
  }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
  }

  .field-grid {
    display: grid;
    grid-template-columns: 112px 1fr auto;
    align-items: center;
    gap: 8px 10px;
  }

  .field-grid label {
    font-weight: 500;
    color: var(--text);
  }

  .span-2 {
    grid-column: span 2;
  }

  input,
  select {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid var(--border-strong);
    background: var(--surface-alt);
    color: var(--text);
    font-family: inherit;
    font-size: 13px;
  }

  input:focus,
  select:focus,
  textarea:focus {
    outline: 2px solid var(--primary);
    outline-offset: -1px;
  }

  .preview {
    margin-top: 10px;
    color: var(--muted);
    font-size: 12.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .action-bar {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  button {
    height: 36px;
    padding: 0 14px;
    border-radius: 8px;
    border: 1px solid transparent;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.12s ease, opacity 0.12s ease;
  }

  button:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }

  .btn-primary {
    min-width: 120px;
    background: var(--primary);
    color: var(--primary-text);
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--primary-hover);
  }

  .btn-danger {
    min-width: 78px;
    background: var(--danger);
    color: var(--danger-text);
  }

  .btn-danger:hover:not(:disabled) {
    background: var(--danger-hover);
  }

  .btn-outline {
    background: transparent;
    border-color: var(--border-strong);
    color: var(--text);
    font-weight: 500;
  }

  .btn-outline:hover:not(:disabled) {
    background: var(--surface-alt);
  }

  .btn-sm {
    height: 30px;
    padding: 0 11px;
    font-size: 12.5px;
  }

  .progress-wrap {
    flex: 1;
    margin-left: 6px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .status-text {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .progress-track {
    height: 8px;
    width: 100%;
    border-radius: 999px;
    background: var(--border);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: var(--primary);
    border-radius: 999px;
    transition: width 0.2s ease;
  }

  .tabs-card {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
  }

  .tab-header {
    display: flex;
    gap: 4px;
    padding: 8px 12px 0;
    border-bottom: 1px solid var(--border);
    background: var(--surface-alt);
  }

  .tab-btn {
    height: 32px;
    padding: 0 14px;
    border-radius: 8px 8px 0 0;
    border: 1px solid transparent;
    border-bottom: none;
    background: transparent;
    color: var(--muted);
    font-weight: 600;
  }

  .tab-btn.active {
    background: var(--surface);
    color: var(--text);
    border-color: var(--border);
    margin-bottom: -1px;
  }

  .tab-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 12px;
    gap: 8px;
  }

  .review-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .check-label {
    flex: 1;
    font-size: 12.5px;
    min-width: 0;
  }

  .check-muted {
    color: var(--muted);
  }

  .check-ok {
    color: var(--ok);
  }

  .check-bad {
    color: var(--bad);
  }

  .toolbar-buttons {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .yaml-editor {
    flex: 1;
    width: 100%;
    min-height: 0;
    resize: none;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-alt);
    color: var(--text);
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    overflow: auto;
  }

  .log-view {
    flex: 1;
    min-height: 0;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-alt);
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.55;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .log-empty {
    color: var(--muted);
  }

  .log-ok {
    color: var(--ok);
  }

  .log-bad {
    color: var(--bad);
  }

  .log-note {
    color: var(--note);
  }

  .log-info {
    color: var(--text);
  }
</style>
