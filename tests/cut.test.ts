// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { clipEnd } from '../shared/timeline'
import { emptyProject, ProjectSchema, type Clip, type Project } from '../shared/types'

const oneClip = (duration: number): Project => {
  const p = emptyProject('cut')
  const added = applyCommand(p, { action: 'add_text', content: 'x',start: 0, duration: 5 }, {} as never)
  const clip: Clip = { ...added.clips[0], type: 'video', trackId: 'v1', start: 0, duration, in: 0, text: null, mediaId: 'med_test' }
  return { ...p, clips: [clip] }
}
const cut = (p: Project, ranges: { start: number; end: number }[]) => applyCommand(p, { action: 'cut_ranges', ranges, ripple: true }, {} as never)

describe('cutting never leaves an unsaveable sliver', () => {
  it('handles the silence ranges that broke autosave', () => {
    const out = cut(oneClip(131.465), [
      { start: 0.04, end: 1.70954 }, { start: 6.28342, end: 6.52421 },
      { start: 9.19448, end: 9.89635 }, { start: 129.305, end: 131.425 },
    ])
    expect(ProjectSchema.safeParse(out).success).toBe(true)
    expect(out.clips).toHaveLength(3)
    expect(out.clips[0]).toMatchObject({ start: 0, in: 1.70954 })
  })

  it('keeps clips back to back with no tiny pieces for many close ranges', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let run = 0; run < 300; run++) {
      const ranges: { start: number; end: number }[] = []
      for (let t = rnd() * 0.15; t < 19; ) {
        const end = t + 0.02 + rnd() * 1.5
        ranges.push({ start: t, end })
        t = end + rnd() * (rnd() < 0.5 ? 0.12 : 3)
      }
      const out = cut(oneClip(20), ranges)
      expect(ProjectSchema.safeParse(out).success).toBe(true)
      let at = 0
      for (const c of out.clips) {
        expect(c.duration).toBeGreaterThan(0.09)
        expect(c.start).toBeCloseTo(at, 3)
        at = clipEnd(c)
      }
    }
  })
})
