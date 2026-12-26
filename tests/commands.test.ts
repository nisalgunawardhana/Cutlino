// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand, CommandError, describeCommand, dryRun, isJobCommand, parseCommands } from '../shared/commands'
import { clipEnd, findFreeStart, projectDuration, reframeAt, splitClipAt } from '../shared/timeline'
import { emptyProject, newClip, type MediaAsset, type Project } from '../shared/types'

const media = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, name: `${id}.mp4`, kind: 'video', mime: 'video/mp4', size: 1, duration: 10, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, rotation: 0,
  createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null, ...over,
})
const M = { a: media('a'), b: media('b', { duration: 4 }), song: media('song', { kind: 'audio', hasVideo: false, duration: 30, width: 0, height: 0 }) }
const ctx = { media: M }

function base(): Project {
  let p = emptyProject('t')
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'b', start: 10 }, ctx)
  return p
}

describe('timeline commands', () => {
  it('adds clips back-to-back without overlap', () => {
    let p = emptyProject('t')
    p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
    p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
    expect(p.clips.map((c) => [c.start, c.duration])).toEqual([[0, 10], [10, 10]])
    expect(p.mediaIds).toEqual(['a'])
  })
  it('splits at the playhead preserving source offsets', () => {
    const b0 = base()
    const p = applyCommand(b0, { action: 'split', target: b0.clips[0].id, at: 4 }, ctx)
    const [l, r] = p.clips.filter((c) => c.mediaId === 'a')
    expect(l.duration).toBeCloseTo(4); expect(r.start).toBeCloseTo(4); expect(r.in).toBeCloseTo(4); expect(r.duration).toBeCloseTo(6)
  })
  it('split honours speed when computing source offset', () => {
    let p = base()
    p = applyCommand(p, { action: 'set_speed', target: p.clips[0].id, speed: 2 }, ctx) // 10s source → 5s on timeline
    expect(p.clips[0].duration).toBeCloseTo(5)
    const pair = splitClipAt(p.clips[0], 2)!
    expect(pair[1].in).toBeCloseTo(4) // 2s of timeline × 2 = 4s of source
  })
  it('refuses to split outside a clip', () => {
    const b0 = base()
    expect(() => applyCommand(b0, { action: 'split', target: b0.clips[0].id, at: 99 }, ctx)).toThrow(CommandError)
  })
  it('trims start and end within media bounds', () => {
    let p = base()
    const id = p.clips[0].id
    p = applyCommand(p, { action: 'trim', target: id, start: 2 }, ctx)
    expect(p.clips[0]).toMatchObject({ start: 2, in: 2 })
    p = applyCommand(p, { action: 'trim', target: id, end: 6 }, ctx)
    expect(clipEnd(p.clips[0])).toBeCloseTo(6)
    p = applyCommand(p, { action: 'trim', target: id, end: 500 }, ctx) // cannot exceed the media
    expect(p.clips[0].duration).toBeLessThanOrEqual(8 + 1e-6)
  })
  it('moves linked clips together and rejects incompatible tracks', () => {
    let p = base()
    p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, ctx)
    const [v, a] = [p.clips.find((c) => c.type === 'video')!, p.clips.find((c) => c.type === 'audio')!]
    expect(v.audio.muted).toBe(true); expect(a.group).toBe(v.group)
    p = applyCommand(p, { action: 'move', target: v.id, start: 3 }, ctx)
    expect(p.clips.find((c) => c.id === a.id)!.start).toBeCloseTo(3)
    expect(() => applyCommand(p, { action: 'move', target: v.id, start: 0, trackId: 'a1' }, ctx)).toThrow(/does not match/)
  })
  it('deletes with ripple', () => {
    let p = base()
    p = applyCommand(p, { action: 'delete', target: p.clips[0].id, ripple: true }, ctx)
    expect(p.clips).toHaveLength(1); expect(p.clips[0].start).toBeCloseTo(0)
  })
  it('cut_ranges removes sections, ripples, and keeps captions in sync', () => {
    let p = base()
    p.captions = { language: 'en', provider: null, visible: true, style: {} as never, cues: [{ id: '1', start: 1, end: 2, text: 'a' }, { id: '2', start: 5, end: 6, text: 'b' }, { id: '3', start: 12, end: 13, text: 'c' }] }
    p = applyCommand(p, { action: 'cut_ranges', ranges: [{ start: 4, end: 7 }], ripple: true }, ctx)
    expect(projectDuration(p)).toBeCloseTo(11)
    expect(p.captions!.cues.map((c) => c.id)).toEqual(['1', '3'])
    expect(p.captions!.cues[1].start).toBeCloseTo(9)
    const a = p.clips.filter((c) => c.mediaId === 'a')
    expect(a).toHaveLength(2); expect(a[1].in).toBeCloseTo(7); expect(a[1].start).toBeCloseTo(4)
  })
  it('keep_ranges is the complement of cut_ranges', () => {
    const p = applyCommand(base(), { action: 'keep_ranges', ranges: [{ start: 2, end: 5 }, { start: 12, end: 13 }] }, ctx)
    expect(projectDuration(p)).toBeCloseTo(4)
  })
  it('duplicate / free-start placement never overlaps', () => {
    const p = base()
    expect(findFreeStart(p, 'v1', 0, 3)).toBeCloseTo(14)
  })
})

describe('adjustments', () => {
  it('colour presets set real grade values and are overridable', () => {
    let p = base()
    p = applyCommand(p, { action: 'apply_preset', target: 'all_video', preset: 'teal-orange' }, ctx)
    expect(p.clips[0].grade.preset).toBe('teal-orange'); expect(p.clips[0].grade.contrast).toBeGreaterThan(0)
    p = applyCommand(p, { action: 'adjust_color', target: p.clips[0].id, settings: { contrast: 0.5 } }, ctx)
    expect(p.clips[0].grade.contrast).toBe(0.5)
  })
  it('lighting intensity scales the preset', () => {
    const full = applyCommand(base(), { action: 'apply_lighting', target: 'all_video', preset: 'dramatic', intensity: 1 }, ctx).clips[0].grade.contrast
    const half = applyCommand(base(), { action: 'apply_lighting', target: 'all_video', preset: 'dramatic', intensity: 0.5 }, ctx).clips[0].grade.contrast
    expect(half).toBeCloseTo(full / 2)
  })
  it('set_format applies platform presets', () => {
    const p = applyCommand(base(), { action: 'set_format', platform: 'tiktok' }, ctx)
    expect(p.settings).toMatchObject({ width: 1080, height: 1920, platform: 'tiktok' })
  })
  it('reframe forces cover fit and interpolates smoothly', () => {
    const b0 = base()
    const p = applyCommand(b0, { action: 'set_reframe', target: b0.clips[0].id, reframe: { keyframes: [{ t: 0, cx: 0.2, cy: 0.5 }, { t: 2, cx: 0.6, cy: 0.5 }], zoom: 1 } }, ctx)
    expect(p.clips[0].transform.fit).toBe('cover')
    expect(reframeAt(p.clips[0].reframe!.keyframes, 1).cx).toBeCloseTo(0.4)
  })
})

describe('AI command safety', () => {
  it('rejects unknown actions, out-of-range values and arbitrary fields', () => {
    const { commands, errors } = parseCommands([
      { action: 'adjust_color', target: 'selected', settings: { contrast: 1.15 } },
      { action: 'run_shell', cmd: 'rm -rf /' },
      { action: 'adjust_color', target: 'selected', settings: { contrast: 99 } },
      { action: 'set_speed', target: 'x', speed: 100 },
      'not even an object',
    ])
    expect(commands).toHaveLength(1)
    expect(errors).toHaveLength(4)
  })
  it('dry-runs semantic errors without throwing', () => {
    const { commands } = parseCommands([{ action: 'split', target: 'does_not_exist', at: 1 }, { action: 'apply_preset', target: 'all', preset: 'nope' }])
    const r = dryRun(base(), commands, ctx)
    expect(r.errors.every(Boolean)).toBe(true)
  })
  it('classifies job commands and describes commands for preview', () => {
    const { commands } = parseCommands([{ action: 'remove_background', target: 'c1' }, { action: 'set_speed', target: 'selected', speed: 2 }])
    expect(commands.map(isJobCommand)).toEqual([true, false])
    expect(describeCommand(commands[1], base())).toMatch(/2×/)
  })
  it('the spec example round-trips', () => {
    const { commands, errors } = parseCommands([{ action: 'adjust_color', target: 'clip_01', settings: { contrast: 1.15, saturation: 1.08, temperature: 0.05 } }])
    expect(errors).toEqual([]); expect(commands).toHaveLength(1)
    expect((commands[0] as unknown as { settings: Record<string, number> }).settings).toMatchObject({ contrast: 0.15, saturation: 0.08, temperature: 0.05 })
  })
})

void newClip
