export interface SyllabusEntry {
  name: string
  path: string
}

export interface AppInit {
  isPackaged: boolean
  defaultParent: string
  lastSyllabus: string | null
  syllabi: SyllabusEntry[]
}

export type DraftResult =
  | { ok: true; text: string; cameFromFolder: boolean }
  | { ok: false; error: string }

export type RegenerateResult = { ok: true; text: string } | { ok: false; error: string }

export type ValidateResult =
  | { ok: true; count: number; checks: number }
  | { ok: false; error: string }

export interface SectionPreview {
  dest: string | null
  shown: string | null
  parentExists?: boolean
}

export type LogLevel = 'info' | 'ok' | 'bad' | 'note'

export type RunEvent =
  | { type: 'start'; dest: string; total: number }
  | { type: 'log'; text: string; level: LogLevel }
  | { type: 'login-needed' }
  | { type: 'logged-in' }
  | { type: 'case'; i: number; done: number; total: number; name: string; status: string }
  | {
      type: 'done'
      okCount: number
      badCount: number
      reportPath: string
      aborted: boolean
      exitCode: number
    }

export interface StartRunPayload {
  dest: string
  casesText: string
  syllabusPath?: string | null
  only?: string
}

export type StartRunResult = { ok: true } | { ok: false; error: string }

export interface CdasiaApi {
  init(): Promise<AppInit>
  listSyllabi(): Promise<SyllabusEntry[]>
  draftCases(syllabusPath: string, dest?: string | null): Promise<DraftResult>
  regenerateCases(syllabusPath: string): Promise<RegenerateResult>
  validateCases(text: string): Promise<ValidateResult>
  previewSection(parentDir: string, folderName: string): Promise<SectionPreview>
  defaultFolderName(syllabusPath: string): Promise<string>
  pickFile(): Promise<SyllabusEntry | null>
  pickFolder(currentParent?: string): Promise<string | null>
  openFolder(targetPath: string): Promise<void>
  startRun(payload: StartRunPayload): Promise<StartRunResult>
  stopRun(): Promise<boolean>
  onRunEvent(callback: (event: RunEvent) => void): () => void
}

declare global {
  interface Window {
    api: CdasiaApi
  }
}
