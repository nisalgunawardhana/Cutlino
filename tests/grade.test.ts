// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { compileGrade, gradeToFfmpeg, monotoneCurve, toneCurveFn } from '../shared/grade'
import { COLOR_PRESETS } from '../shared/presets'
import { defaultGrade } from '../shared/types'

describe('grade pipeline', () => {
  it('neutral grade is the identity and emits no filters', () => {
    const g = defaultGrade()
    expect(compileGrade(g).isNeutral).toBe(true)
    expect(gradeToFfmpeg(g)).toEqual([])
  })
  it('exposure and temperature change the output', () => {
    const g = { ...defaultGrade(), exposure: 1, temperature: 0.4 }
    const f = gradeToFfmpeg(g)
    expect(f.some((x) => x.startsWith('colorchannelmixer'))).toBe(true)
    expect(f.some((x) => x.startsWith('curves'))).toBe(true)
    expect(toneCurveFn(g, 'r')(0.3)).toBeGreaterThan(0.3)
  })
  it('curves are monotone and pass through control points', () => {
    const c = monotoneCurve([{ x: 0.5, y: 0.7 }])
    expect(c(0.5)).toBeCloseTo(0.7, 3)
    let prev = -1
    for (let i = 0; i <= 100; i++) { const y = c(i / 100); expect(y).toBeGreaterThanOrEqual(prev - 1e-9); prev = y }
  })
  it('every preset compiles to valid, bounded filters', () => {
    for (const p of COLOR_PRESETS) {
      const g = { ...defaultGrade(), ...p.grade }
      const c = compileGrade(g)
      expect(c.isNeutral).toBe(false)
      for (const ch of [c.curves.r, c.curves.g, c.curves.b]) ch.forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) })
      expect(gradeToFfmpeg(g).join(',')).not.toMatch(/NaN|undefined/)
    }
  })
})
