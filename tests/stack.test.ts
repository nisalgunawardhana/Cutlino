// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { arrangeClip, moveTrack } from '../shared/stack'
import { emptyProject, newClip, type Clip, type Project } from '../shared/types'

const clip = (id: string, trackId: string): Clip => ({ ...newClip({ trackId, type: 'image', name: id, start: 0, duration: 5 }), id })
const project = (): Project => ({ ...emptyProject('t'), clips: [clip('main', 'v1'), clip('a', 'v2'), clip('b', 'v3')] })
/** clip names from bottom layer to top */
const stack = (p: Project) => p.tracks.filter((t) => t.kind === 'video').flatMap((t) => p.clips.filter((c) => c.trackId === t.id).map((c) => c.id))

describe('layer order', () => {
  it('steps and jumps a clip through the stack', () => {
    const p = project()
    expect(stack(arrangeClip(p, 'a', 'forward'))).toEqual(['main', 'b', 'a'])
    expect(stack(arrangeClip(p, 'b', 'backward'))).toEqual(['main', 'b', 'a'])
    expect(stack(arrangeClip(p, 'b', 'back'))).toEqual(['b', 'main', 'a'])
    expect(stack(arrangeClip(p, 'a', 'backward'))).toEqual(['a', 'main', 'b'])
  })

  it('does nothing at the end of the stack, and never moves onto the main track', () => {
    const p = project()
    expect(arrangeClip(p, 'b', 'front')).toBe(p)
    expect(arrangeClip(p, 'main', 'forward')).toBe(p)
    expect(arrangeClip(p, 'b', 'back').clips.find((c) => c.id === 'b')!.trackId).not.toBe('v1')
  })

  it('reorders whole layers', () => {
    expect(stack(moveTrack(project(), 'v3', 'v1'))).toEqual(['b', 'main', 'a'])
    expect(stack(moveTrack(project(), 'v1', 'v3'))).toEqual(['a', 'b', 'main'])
  })
})
