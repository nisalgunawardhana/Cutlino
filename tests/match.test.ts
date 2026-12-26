// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { curvesFromHistograms } from '../server/vision/match'
import { gradeToFfmpeg } from '../shared/grade'
import { defaultGrade, ColorGradeSchema } from '../shared/types'
import { applyCommand } from '../shared/commands'
import { emptyProject, newClip } from '../shared/types'
import { monotoneCurve } from '../shared/grade'

/** Histogram of 3 channels concentrated around given centre values (0‥255) with some spread. */
const hist = (centres: [number, number, number], spread = 30) =>
  centres.map((c) => { const h = new Float64Array(256); for (let i = 0; i < 256; i++) h[i] = Math.exp(-((i - c) ** 2) / (2 * spread * spread)); return h })

describe('reference look matching', () => {
  it('is the identity when clip and reference have the same distribution', () => {
    const h = hist([100, 120, 140])
    const { curves } = curvesFromHistograms(h, h, 1)
    for (const ch of ['r', 'g', 'b'] as const) for (const p of curves[ch]) expect(Math.abs(p.y - p.x)).toBeLessThan(0.03)
  })
  it('brightens and cools a dim, orange clip towards a brighter neutral reference', () => {
    const dimOrange = hist([120, 95, 80]), neutral = hist([150, 140, 130])
    const { curves, stats } = curvesFromHistograms(dimOrange, neutral, 1)
    const at = (ch: 'r' | 'g' | 'b', x: number) => monotoneCurve(curves[ch])(x)
    expect(at('b', 0.31)).toBeGreaterThan(0.45)   // blue (mean 80 → ≈130) is lifted the most
    expect(at('g', 0.37)).toBeGreaterThan(0.45)
    expect(at('r', 0.47) - 0.47).toBeLessThan(at('b', 0.31) - 0.31) // red moves less than blue ⇒ orange cast reduced
    expect(stats.refLuma).toBeGreaterThan(stats.clipLuma)
  })
  it('produces monotone curves and honours strength 0 as identity', () => {
    const { curves } = curvesFromHistograms(hist([60, 90, 110], 20), hist([160, 150, 120], 50), 0.8)
    for (const ch of ['r', 'g', 'b'] as const) for (let i = 1; i < curves[ch].length; i++) expect(curves[ch][i].y).toBeGreaterThanOrEqual(curves[ch][i - 1].y - 1e-9)
    const zero = curvesFromHistograms(hist([60, 90, 110]), hist([200, 200, 200]), 0).curves
    for (const p of zero.g) expect(p.y).toBeCloseTo(p.x, 3)
  })
  it('produced curves survive grade schema validation and compile to FFmpeg', () => {
    const { curves } = curvesFromHistograms(hist([90, 80, 70]), hist([140, 135, 130]), 0.8)
    const g = { ...defaultGrade(), curves: { master: [], ...curves } }
    expect(ColorGradeSchema.safeParse(g).success).toBe(true)
    expect(gradeToFfmpeg(g).some((f) => f.startsWith('curves='))).toBe(true)
  })
})

describe('noise reduction + studio preset', () => {
  it('denoise compiles to hqdn3d before sharpening', () => {
    const f = gradeToFfmpeg({ ...defaultGrade(), denoise: 0.5, sharpness: 0.3 })
    expect(f[0]).toMatch(/^hqdn3d=4:3:6:4\.5$/); expect(f.findIndex((x) => x.startsWith('unsharp'))).toBeGreaterThan(0)
    expect(gradeToFfmpeg({ ...defaultGrade() }).length).toBe(0)
  })
  it('studio-clean preset applies denoise + sharpen and validates', () => {
    let p = emptyProject('t'); p = { ...p, clips: [newClip({ trackId: 'v1', type: 'video', name: 'v', duration: 5 })] }
    p = applyCommand(p, { action: 'apply_preset', target: 'all_video', preset: 'studio-clean' })
    expect(p.clips[0].grade.denoise).toBeCloseTo(0.3); expect(p.clips[0].grade.sharpness).toBeGreaterThan(0)
    expect(ColorGradeSchema.safeParse(p.clips[0].grade).success).toBe(true)
  })
})
