/** CDAsia URLs and browser identity (pure; no Electron imports). */

/** CDAsia through the OpenAthens proxy the tool was built with. Override with CDASIA_URL. */
export const DEFAULT_BASE = 'https://cdasiaonline-com.ap2.proxy.openathens.net'

export function getBase(env: Record<string, string | undefined> = process.env): string {
  return (env.CDASIA_URL || DEFAULT_BASE).replace(/\/+$/, '')
}

/** The search-results URL for `citation=…` or `number=…` (same parameters as the Python version). */
export function searchUrl(query: Record<string, string>, base = getBase()): string {
  const params = new URLSearchParams({
    result: 'true',
    ...query,
    library: 'All',
    perPage: '50',
    page: '1',
    sortByReferenceNo: 'default',
    sortByDate: 'default'
  })
  return `${base}/?${params.toString()}`
}

/**
 * Turn Electron's user agent into a plain Chrome one. Google/Microsoft SSO behind OpenAthens may refuse
 * embedded browsers, so drop `Electron/<ver>` and the app's own `<name>/<ver>` token (the packaged
 * product name contains spaces, e.g. `CDAsia Case Downloader/1.0.0`).
 */
export function toChromeUserAgent(ua: string): string {
  return ua
    .replace(/\s+Electron\/[\d.]+/g, '')
    .replace(/(\(KHTML, like Gecko\))\s+.*?(?=\s+Chrome\/)/, '$1')
}
