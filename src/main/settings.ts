import { app } from 'electron'
import * as fs from 'node:fs'
import * as path from 'node:path'

export interface UserSettings {
  parent?: string
  syllabus?: string
  recentSyllabi?: string[]
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function loadSettings(): UserSettings {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as UserSettings) : {}
  } catch {
    return {}
  }
}

export function saveSettings(patch: Partial<UserSettings>): UserSettings {
  const prev = loadSettings()
  const recent = new Set<string>(prev.recentSyllabi ?? [])
  if (patch.syllabus) {
    recent.delete(patch.syllabus)
    const updated = [patch.syllabus, ...Array.from(recent)].slice(0, 15)
    patch = { ...patch, recentSyllabi: updated }
  }
  const next: UserSettings = { ...prev, ...patch }
  const target = settingsPath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(next, null, 2), 'utf8')
  return next
}
