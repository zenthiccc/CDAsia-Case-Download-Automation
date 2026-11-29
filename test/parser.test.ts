import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { logicalLines, parseCase, splitCases, toYaml } from '../src/core/parser'

const REPO_ROOT = path.resolve(__dirname, '..')

describe('parser', () => {
  it('matches the Python golden fixture byte for byte on the example syllabus', () => {
    const syllabusPath = path.join(REPO_ROOT, 'syllabi', 'example-consti-art7-sec16to17.md')
    const fixturePath = path.join(REPO_ROOT, 'test', 'fixtures', 'example-consti-art7-sec16to17.yaml')

    const syllabusText = fs.readFileSync(syllabusPath, 'utf8')
    // Normalize CRLF on Windows checkouts (core.autocrlf=true) since toYaml emits LF.
    const expected = fs.readFileSync(fixturePath, 'utf8').replace(/\r\n/g, '\n')
    const actual = toYaml(syllabusText, path.basename(syllabusPath))

    expect(actual).toBe(expected)
  })

  it('rejoins wrapped citations, trailing hyphens, and open notes while dropping page numbers', () => {
    const input = [
      '42',
      'Foo v. COA –',
      '437 SCRA 655 [2004] (wrapped note',
      'continues here)',
      'Bar v. Baz, G.R. No. E-',
      '02235, November 23,',
      '2021 (note)'
    ].join('\n')

    expect(logicalLines(input)).toEqual([
      'Foo v. COA – 437 SCRA 655 [2004] (wrapped note continues here)',
      'Bar v. Baz, G.R. No. E-02235, November 23, 2021 (note)'
    ])
  })

  it('splits lines naming two cases only when right side has its own X v. Y and citation', () => {
    expect(splitCases('A v. B, GR 1; C v. D, GR 2')).toEqual(['A v. B, GR 1', 'C v. D, GR 2'])
    expect(splitCases('Guingona v. Gonzales – 214 SCRA 789 and MR – 219 SCRA 326')).toEqual([
      'Guingona v. Gonzales – 214 SCRA 789 and MR – 219 SCRA 326'
    ])
  })

  it('extracts OPTIONAL / (NEW) tags, lead-ins, and flags bare citations with # CHECK', () => {
    const [optCase, optChecks] = parseCase(
      '• OPTIONAL: See also: Calderon v. Carale – 208 SCRA 254 [1992] (NLRC)'
    )
    expect(optCase.name).toBe('Calderon v. Carale (OPTIONAL)')
    expect(optCase.citation).toBe('208 SCRA 254')
    expect(optCase.note).toBe('See also: NLRC')
    expect(optCase.year).toBe(1992)
    expect(optChecks).toEqual([])

    const [bareCase, bareChecks] = parseCase('Pobre v. Mendieta – 224 738 [1993]')
    expect(bareCase.citation).toBe('224 SCRA 738')
    expect(bareChecks).toHaveLength(1)
    expect(bareChecks[0]).toContain('assumed SCRA')
  })
})
