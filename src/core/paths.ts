import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export interface AppPaths {
  isPackaged: boolean
  rootDir: string
  templatesDir: string
  syllabiDir: string | null
  defaultParentDir: string
}

function findDevRoot(startDir: string): string {
  let dir = path.resolve(startDir)
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, 'templates')) && fs.existsSync(path.join(dir, 'package.json'))) {
      return dir
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return process.cwd()
}

/**
 * Resolve templates and syllabi locations in both development (repo root)
 * and packaged builds (process.resourcesPath), with no Electron imports.
 */
export function getAppPaths(): AppPaths {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const packagedTemplates = resourcesPath ? path.join(resourcesPath, 'templates') : null
  const isPackaged = Boolean(packagedTemplates && fs.existsSync(packagedTemplates))

  if (isPackaged && resourcesPath && packagedTemplates) {
    const downloads = path.join(os.homedir(), 'Downloads')
    return {
      isPackaged: true,
      rootDir: resourcesPath,
      templatesDir: packagedTemplates,
      syllabiDir: null,
      defaultParentDir: fs.existsSync(downloads) ? downloads : os.homedir()
    }
  }

  const rootDir = findDevRoot(typeof __dirname !== 'undefined' ? __dirname : process.cwd())
  return {
    isPackaged: false,
    rootDir,
    templatesDir: path.join(rootDir, 'templates'),
    syllabiDir: path.join(rootDir, 'syllabi'),
    defaultParentDir: path.dirname(rootDir)
  }
}
