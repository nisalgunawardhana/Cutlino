// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { planSegments, sliceClip } from '../server/render/segments'
import { maxClipsPerPass } from '../server/system'
import { newClip } from '../shared/types'

const clip = (start: number, duration: number, extra: Parameters<typeof newClip>[0] | object = {}) =>
  newClip({ trackId: 'v1', type: 'video', name: 'c', start, duration, ...extra })
const row = (n: number, len = 2) => Array.from({ length: n }, (_, i) => clip(i * len, len))

describe('export passes', () => {
  it('covers the timeline without gaps and limits pictures per pass', () => {
    const passes = planSegments(row(20), 40, 30, 6)
    expect(passes[0].from).toBe(0)
    expect(passes.at(-1)!.to).toBe(40)
    passes.slice(1).forEach((p, i) => expect(p.from).toBe(passes[i].to))
    for (const p of passes) expect(row(20).filter((c) => sliceClip(c, p, 30)).length).toBeLessThanOrEqual(6)
  })

  it('uses one pass for a short timeline', () => {
    expect(planSegments(row(3), 6, 30, 6)).toHaveLength(1)
  })

  it('never ends a pass inside a transition', () => {
    const logo = clip(0, 20, { type: 'image' })
    const clips = [...row(10).map((c) => ({ ...c, transitionIn: { type: 'fade' as const, duration: 0.5 } })), { ...logo, transitionIn: { type: 'fade' as const, duration: 3 } }]
    for (const p of planSegments(clips, 20, 30, 2).slice(1)) expect(p.from).toBeGreaterThanOrEqual(3)
  })

  it('slices a spanning clip: source position moves on and cut-side transitions are dropped', () => {
    const c = clip(1, 8, { in: 5, speed: 2, transitionIn: { type: 'fade', duration: 0.5 }, transitionOut: { type: 'fade', duration: 0.5 } })
    const s = sliceClip(c, { from: 3, to: 6 }, 30)!
    expect([s.start, s.duration, s.in]).toEqual([0, 3, 9])
    expect([s.transitionIn, s.transitionOut]).toEqual([null, null])
    expect(sliceClip(c, { from: 9, to: 12 }, 30)).toBeNull()
  })

  it('opens fewer inputs on smaller computers and bigger frames', () => {
    expect(maxClipsPerPass(1920, 1080, 8)).toBeLessThan(maxClipsPerPass(1280, 720, 16))
    expect(maxClipsPerPass(3840, 2160, 4)).toBeGreaterThanOrEqual(2)
  })
})
