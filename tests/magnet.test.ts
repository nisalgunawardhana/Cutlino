// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { insertIndex, magnetize, placeOnMain } from '../shared/magnet'
import { emptyProject, newClip, type Clip, type Project } from '../shared/types'

const clip = (id: string, start: number, duration: number, extra: Partial<Clip> = {}): Clip => ({ ...newClip({ trackId: 'v1', type: 'video', name: id, start, duration }), id, mediaId: 'm', ...extra })
const project = (clips: Clip[], cues: [number, number, string][] = []): Project => ({
  ...emptyProject('t'), clips,
  captions: { ...({} as NonNullable<Project['captions']>), cues: cues.map(([start, end, text]) => ({ id: text, start, end, text })) },
})
const starts = (p: Project) => Object.fromEntries(p.clips.map((c) => [c.id, +c.start.toFixed(3)]))
const cueTimes = (p: Project) => p.captions!.cues.map((q) => [q.id, +q.start.toFixed(3), +q.end.toFixed(3)])

describe('magnetic main track', () => {
  it('closes leading and middle gaps, carrying captions and overlays; music stays', () => {
    const music = clip('music', 20, 5, { trackId: 'a2', type: 'audio' })
    music.audio = { ...music.audio, role: 'music' }
    const p = magnetize(project([clip('a', 2, 3), clip('b', 30, 4), clip('title', 31, 1, { trackId: 'v3', type: 'text' }), music], [[2.5, 3, 'hi'], [30.5, 31, 'there']]))
    expect(starts(p)).toEqual({ a: 0, b: 3, title: 4, music: 20 })
    expect(cueTimes(p)).toEqual([['hi', 0.5, 1], ['there', 3.5, 4]])
  })

  it('drops captions whose footage was deleted', () => {
    const before = project([clip('a', 0, 3), clip('b', 3, 3), clip('c', 6, 3)], [[1, 2, 'one'], [4, 5, 'two'], [7, 8, 'three']])
    const p = magnetize(applyCommand(before, { action: 'delete', target: 'b' }), before)
    expect(starts(p)).toEqual({ a: 0, c: 3 })
    expect(cueTimes(p)).toEqual([['one', 1, 2], ['three', 4, 5]])
  })

  it('keeps a trimmed clip in place even when its edge passes a short neighbour', () => {
    const before = project([clip('a', 0, 1), clip('b', 1, 5, { in: 4 })])
    const after = { ...before, clips: [before.clips[0], { ...before.clips[1], start: -2, duration: 8, in: 1 }] }
    expect(starts(magnetize(after, before))).toEqual({ a: 0, b: 1 })
  })

  it('returns the same object when nothing needs to move', () => {
    const p = project([clip('a', 0, 3), clip('b', 3, 3)])
    expect(magnetize(p)).toBe(p)
  })

  it('leaves a background-only or locked main track alone', () => {
    const bg = project([clip('bg', 5, 3, { type: 'background' })])
    expect(magnetize(bg)).toBe(bg)
    const locked = project([clip('a', 5, 3)])
    locked.tracks = locked.tracks.map((t) => (t.id === 'v1' ? { ...t, locked: true } : t))
    expect(magnetize(locked)).toBe(locked)
  })

  it('reorders by drop position and moves captions with their clip', () => {
    const p = project([clip('a', 0, 4), clip('b', 4, 2), clip('c', 6, 4)], [[1, 2, 'A'], [7, 8, 'C']])
    expect(insertIndex(p, 'c', 0.5)).toBe(0)
    const moved = placeOnMain(p, 'c', 0)
    expect(starts(moved)).toEqual({ c: 0, a: 4, b: 8 })
    expect(cueTimes(moved)).toEqual([['C', 1, 2], ['A', 5, 6]])
  })

  it('moves several selected clips together, in their time order', () => {
    const p = project([clip('a', 0, 1), clip('b', 1, 2), clip('c', 3, 3), clip('d', 6, 4)], [[1.5, 2, 'B'], [7, 8, 'D']])
    const moved = placeOnMain(p, ['d', 'b'], insertIndex(p, ['d', 'b'], 0))
    expect(starts(moved)).toEqual({ b: 0, d: 2, a: 6, c: 7 })
    expect(cueTimes(moved)).toEqual([['B', 0.5, 1], ['D', 3, 4]])
  })

  it('pulls an overlay clip into the main track', () => {
    const p = project([clip('a', 0, 4), clip('b', 4, 4), clip('o', 20, 2, { trackId: 'v2' })])
    const moved = placeOnMain(p, 'o', insertIndex(p, 'o', 4))
    expect(starts(moved)).toEqual({ a: 0, o: 4, b: 6 })
    expect(moved.clips.find((c) => c.id === 'o')!.trackId).toBe('v1')
  })
})
