import { describe, expect, it } from 'vitest'
import { AbortError, abortableSleep, timeout } from '../src/core/abort'
import { DEFAULT_BASE, getBase, searchUrl, toChromeUserAgent } from '../src/core/site'

describe('site helpers', () => {
  it('resolves base URL from env and strips trailing slashes', () => {
    expect(getBase({})).toBe(DEFAULT_BASE)
    expect(getBase({ CDASIA_URL: 'https://cdasiaonline.com///' })).toBe('https://cdasiaonline.com')
  })

  it('builds CDAsia search URLs matching the Python query parameters', () => {
    const url = searchUrl({ citation: '156 SCRA 549' }, 'https://example.test')
    const parsed = new URL(url)
    expect(parsed.origin).toBe('https://example.test')
    expect(parsed.searchParams.get('result')).toBe('true')
    expect(parsed.searchParams.get('citation')).toBe('156 SCRA 549')
    expect(parsed.searchParams.get('library')).toBe('All')
    expect(parsed.searchParams.get('perPage')).toBe('50')
    expect(parsed.searchParams.get('page')).toBe('1')
  })

  it('strips Electron and both dev and spaced packaged app tokens from User-Agent', () => {
    const devUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) cdasia-case-downloader/1.0.0 Chrome/136.0.0.0 Electron/44.7.2 Safari/537.36'
    const packagedUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) CDAsia Case Downloader/1.0.0 Chrome/136.0.0.0 Electron/44.11.6 Safari/537.36'
    const expected =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'

    expect(toChromeUserAgent(devUa)).toBe(expected)
    expect(toChromeUserAgent(packagedUa)).toBe(expected)
  })
})

describe('abort helpers', () => {
  it('rejects immediately when signal is already aborted or aborts mid-sleep', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(abortableSleep(5000, ac.signal)).rejects.toBeInstanceOf(AbortError)

    const ac2 = new AbortController()
    const p = abortableSleep(5000, ac2.signal)
    ac2.abort()
    await expect(p).rejects.toBeInstanceOf(AbortError)
  })

  it('resolves timeout and supports cancellation without throwing', async () => {
    const t = timeout(5)
    expect(await t.promise).toBe('timeout')
    t.cancel()
  })
})
