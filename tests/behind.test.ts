// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { behindLayers, missingSubjects, subjectSlice, subjectWindows } from '../shared/behind'
import { defaultCaptionStyle } from '../shared/presets'
import { emptyProject, newClip, type Clip, type Project } from '../shared/types'

const clip = (id: string, trackId: string, type: Clip['type'], start: number, duration: number, extra: Partial<Clip> = {}): Clip =>
  ({ ...newClip({ trackId, type, name: id, start, duration, mediaId: type === 'video' ? 'm' : null }), id, ...extra })
const behind = { outline: 8, color: '#ffffff' }
const matte = (from: number, to: number) => ({ previewMediaId: 'p', matteMediaId: 'k', from, to, model: 'x' })
const project = (...clips: Clip[]): Project => ({ ...emptyProject('t'), clips })

describe('behind me', () => {
  const main = clip('main', 'v1', 'video', 0, 20, { in: 10 })
  const word = clip('word', 'v2', 'text', 5, 4, { behind })

  it('draws the person again only while an item is behind them', () => {
    const w = subjectWindows(project(main, word))
    expect(w.map((x) => [x.clip.id, x.start, x.end])).toEqual([['main', 5, 9]])
    expect(subjectSlice(w[0], 0)).toBeNull()
  })

  it('asks for the source range with room to nudge, then uses it', () => {
    expect(missingSubjects(project(main, word))).toEqual([{ clipId: 'main', from: 13, to: 21 }])
    const done = project({ ...main, subject: matte(13, 21) }, word)
    expect(missingSubjects(done)).toEqual([])
    const s = subjectSlice(subjectWindows(done)[0], 0)!
    expect([s.start, s.duration, s.in, s.audio.muted]).toEqual([5, 4, 15, true])
  })

  it('keeps the old range when a second item needs more of the same clip', () => {
    const later = clip('later', 'v2', 'text', 15, 2, { behind })
    expect(missingSubjects(project({ ...main, subject: matte(13, 21) }, word, later))).toEqual([{ clipId: 'main', from: 13, to: 29 }])
  })

  it('splits pictures into main, behind and in front', () => {
    const logo = clip('logo', 'v2', 'image', 5, 4, { behind })
    const top = clip('top', 'v3', 'image', 0, 3)
    const l = behindLayers(project({ ...main, subject: matte(13, 21) }, logo, top), [main, logo, top])
    expect(l.under.map((c) => c.id)).toEqual(['main'])
    expect(l.behind.map((c) => c.id)).toEqual(['logo'])
    expect(l.subjects).toHaveLength(1)
    expect(l.over.map((c) => c.id)).toEqual(['top'])
  })
})

describe('captions behind me', () => {
  const main = clip('main', 'v1', 'video', 0, 30)
  const captions = (behindStyle?: { outline: number; color: string }) => ({
    language: 'en', provider: null, visible: true, style: { ...defaultCaptionStyle(), behind: behindStyle },
    cues: [{ id: 'a', start: 2, end: 4, text: 'one' }, { id: 'b', start: 4.5, end: 6, text: 'two' }, { id: 'c', start: 20, end: 22, text: 'three' }],
  })

  it('cuts the person out for the captions, bridging short pauses', () => {
    const p = { ...project(main), captions: captions(behind) }
    expect(subjectWindows(p).map((w) => [w.start, w.end])).toEqual([[2, 6], [20, 22]])
    expect(missingSubjects(p)).toEqual([{ clipId: 'main', from: 0, to: 24 }])
  })

  it('leaves ordinary captions on top', () => {
    expect(subjectWindows({ ...project(main), captions: captions() })).toEqual([])
  })
})
