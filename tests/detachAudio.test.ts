// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand, type CommandContext } from '../shared/commands'
import { hasDetachedAudio, isLinkedAV } from '../shared/timeline'
import { emptyProject, type MediaAsset } from '../shared/types'

const vid: MediaAsset = { id: 'a', name: 'a.mp4', kind: 'video', mime: 'video/mp4', size: 1, duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null }
const ctx: CommandContext = { media: { a: vid, b: { ...vid, id: 'b' } } }
const start = () => applyCommand(emptyProject('t'), { action: 'add_media_clip', mediaId: 'a', start: 0 }, ctx)

describe('detaching audio', () => {
  it('can leave video and audio independent', () => {
    let p = start()
    p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id, linked: false }, ctx)
    const [v, a] = p.clips
    expect(v.audio.muted).toBe(true)
    expect([a.type, a.start, a.audio.muted, a.group, v.group]).toEqual(['audio', v.start, false, null, null])
    expect(hasDetachedAudio(p, v)).toBe(true)
    expect(() => applyCommand(p, { action: 'detach_audio', target: v.id }, ctx)).toThrow(/already/)
  })

  it('keeps them linked by default and can unlink them later', () => {
    let p = start()
    p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, ctx)
    expect(isLinkedAV(p, p.clips[0])).toBe(true)
    p = applyCommand(p, { action: 'unlink_audio', target: p.clips[1].id }, ctx)
    expect(p.clips.map((c) => c.group)).toEqual([null, null])
  })

  it('stays in sync when the first audio track is busy there', () => {
    let p = start()
    p = applyCommand(p, { action: 'add_media_clip', mediaId: 'b', start: 0, track: 'audio' }, ctx)
    const busy = p.clips[1].trackId
    p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id, linked: false }, ctx)
    const audio = p.clips[2]
    expect(audio.start).toBe(p.clips[0].start)
    expect(audio.trackId).not.toBe(busy)
  })
})
