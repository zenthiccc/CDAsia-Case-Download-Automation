import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate } from '../src/core/cases'

const REPO_ROOT = path.resolve(__dirname, '..')

describe('validate', () => {
  it('validates the reviewed example yaml and preserves int vs string G.R. numbers', () => {
    const reviewedPath = path.join(
      REPO_ROOT,
      'syllabi',
      'example-consti-art7-sec16to17.reviewed.yaml'
    )
    const cases = validate(fs.readFileSync(reviewedPath, 'utf8'))
    expect(cases).toHaveLength(19)
    const angAngco = cases.find((c) => c.name.includes('Ang-Angco'))
    expect(angAngco?.gr).toBe('L-17169')
    expect(angAngco?.citation).toBe('9 SCRA 619')
  })

  it('matches yaml.safe_load on integer gr, string gr, and string-to-list match', () => {
    const cases = validate(`
- name: Flores v. Drilon
  gr: 104732
  match: Flores
- name: Ang-Angco v. Castillo
  gr: L-17169
  match: [Ang-Angco]
`)
    expect(cases[0].gr).toBe(104732)
    expect(cases[0].match).toEqual(['Flores'])
    expect(cases[1].gr).toBe('L-17169')
  })

  it('rejects invalid yaml, empty input, missing name, and missing citation/gr', () => {
    expect(() => validate(':\n  - [unclosed')).toThrow(/not valid yaml/i)
    expect(() => validate('# only comments\n')).toThrow(/no cases found/i)
    expect(() => validate('- citation: 1 SCRA 1\n')).toThrow(/case 1 has no name/i)
    expect(() => validate('- name: Missing Cite\n')).toThrow(/needs a citation or gr/i)
  })
})
