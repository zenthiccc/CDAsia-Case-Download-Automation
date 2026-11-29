import { describe, expect, it } from 'vitest'
import { fold, pick, type SearchRow } from '../src/core/pick'

describe('fold & pick', () => {
  it('folds accents and case so Pano matches Paño', () => {
    expect(fold('Paño')).toBe('pano')
    expect(fold('Lacson-Magallanes Co., Inc. v. Paño')).toContain(fold('Pano'))
  })

  it('filters by match word accent-insensitively', () => {
    const rows: SearchRow[] = [
      { index: 0, ref: 'G.R. No. L-27811', title: 'Lacson-Magallanes Co., Inc. v. Paño', date: 'Nov 17, 1967' },
      { index: 1, ref: 'G.R. No. L-11111', title: 'Other v. Case', date: 'Nov 17, 1967' }
    ]
    const hits = pick(rows, { match: ['Pano'] })
    expect(hits).toHaveLength(1)
    expect(hits[0].index).toBe(0)
  })

  it('prefers matching year and prefers main decision over resolution', () => {
    const rows: SearchRow[] = [
      { index: 0, ref: 'G.R. No. 225973 (Resolution)', title: 'Ocampo v. Enriquez', date: 'August 08, 2017' },
      { index: 1, ref: 'G.R. No. 225973', title: 'Ocampo v. Enriquez', date: 'November 08, 2016' },
      { index: 2, ref: 'G.R. No. 225973 (Resolution)', title: 'Ocampo v. Enriquez', date: 'December 01, 2016' }
    ]
    const hits = pick(rows, { match: ['Ocampo'], year: 2016 })
    expect(hits).toHaveLength(1)
    expect(hits[0].index).toBe(1)
  })

  it('falls back to resolutions when only resolutions exist', () => {
    const rows: SearchRow[] = [
      { index: 0, ref: 'G.R. No. 12345 (Resolution)', title: 'Foo v. Bar', date: 'Jan 1, 2020' }
    ]
    expect(pick(rows, { match: ['Foo'], year: 2020 })).toHaveLength(1)
  })
})
