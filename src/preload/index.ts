import { contextBridge, ipcRenderer } from 'electron'
import type { CdasiaApi, RunEvent } from './index.d'

const api: CdasiaApi = {
  init: () => ipcRenderer.invoke('app:init'),
  listSyllabi: () => ipcRenderer.invoke('syllabi:list'),
  draftCases: (syllabusPath, dest) => ipcRenderer.invoke('cases:draft', syllabusPath, dest),
  regenerateCases: (syllabusPath) => ipcRenderer.invoke('cases:regenerate', syllabusPath),
  validateCases: (text) => ipcRenderer.invoke('cases:validate', text),
  previewSection: (parentDir, folderName) =>
    ipcRenderer.invoke('section:preview', parentDir, folderName),
  defaultFolderName: (syllabusPath) => ipcRenderer.invoke('section:defaultName', syllabusPath),
  pickFile: () => ipcRenderer.invoke('dialog:pickFile'),
  pickFolder: (currentParent) => ipcRenderer.invoke('dialog:pickFolder', currentParent),
  openFolder: (targetPath) => ipcRenderer.invoke('folder:open', targetPath),
  startRun: (payload) => ipcRenderer.invoke('run:start', payload),
  stopRun: () => ipcRenderer.invoke('run:stop'),
  onRunEvent: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, data: RunEvent): void => {
      callback(data)
    }
    ipcRenderer.on('run:event', listener)
    return () => {
      ipcRenderer.removeListener('run:event', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
