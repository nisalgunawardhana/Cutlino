// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { reframeAt } from '../shared/timeline'
import { ProjectSchema, emptyProject, type MediaAsset } from '../shared/types'

const m: MediaAsset = { id: 'a', name: 'a.mp4', kind: 'video', mime: 'video/mp4', size: 1, duration: 20, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null }
const ctx = { media: { a: m } }
// subject drifts from the left (cx .3) to the right (cx .7) over 10 s
const reframed = () => {
  let p = emptyProject('r')
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
  return applyCommand(p, { action: 'set_reframe', target: p.clips[0].id, reframe: { zoom: 1, keyframes: Array.from({ length: 11 }, (_, i) => ({ t: i, cx: 0.3 + i * 0.04, cy: 0.5 })) } }, ctx)
}

describe('reframe survives editing', () => {
  it('splitting a reframed clip keeps the project saveable and the framing continuous', () => {
    const p = reframed()
    const id = p.clips[0].id
    const out = applyCommand(p, { action: 'split', target: id, at: 4 }, ctx)
    expect(ProjectSchema.safeParse(out).success).toBe(true) // used to fail: negative keyframe times were rejected by the server (400 on autosave)
    const [left, right] = out.clips.filter((c) => c.type === 'video').sort((a, b) => a.start - b.start)
    // the right half starts exactly where the left half ended
    expect(reframeAt(right.reframe!.keyframes, 0).cx).toBeCloseTo(reframeAt(left.reframe!.keyframes, 4).cx, 3)
    expect(reframeAt(right.reframe!.keyframes, 3).cx).toBeCloseTo(0.3 + 7 * 0.04, 3)
  })
  it('cutting the middle out keeps both halves valid and aligned', () => {
    const p = reframed()
    const out = applyCommand(p, { action: 'cut_ranges', ranges: [{ start: 3, end: 6 }], ripple: true }, ctx)
    expect(ProjectSchema.safeParse(out).success).toBe(true)
    const right = out.clips.filter((c) => c.type === 'video').sort((a, b) => a.start - b.start)[1]
    expect(reframeAt(right.reframe!.keyframes, 0).cx).toBeCloseTo(0.3 + 6 * 0.04, 3) // source second 6
  })
  it('trimming the start re-bases the keyframes', () => {
    const p = reframed()
    const out = applyCommand(p, { action: 'trim', target: p.clips[0].id, start: 5 }, ctx)
    expect(ProjectSchema.safeParse(out).success).toBe(true)
    expect(reframeAt(out.clips[0].reframe!.keyframes, 0).cx).toBeCloseTo(0.3 + 5 * 0.04, 3)
  })
})
