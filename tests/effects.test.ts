// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyDissolves, cubeText, densify, hslLut, keyValue, pasteClips, sampleAt, shiftKeys } from '../shared/effects'
import { applyCommand } from '../shared/commands'
import { STYLE_PACKS } from '../shared/hooks'
import { planRender } from '../server/render/build'
import { defaultCaptionStyle } from '../shared/presets'
import { ExportOptionsSchema, defaultGrade, emptyProject, newClip, type Clip, type MediaAsset, type Project } from '../shared/types'

const clip = ({ id = 'a', start = 0, duration = 4, ...extra }: Partial<Clip>): Clip =>
  ({ ...newClip({ id, name: id, trackId: 'v1', type: 'video', start, duration, mediaId: 'm1' }), ...extra })
const emptyWith = () => emptyProject('t')

const withClips = (...clips: Clip[]): Project => ({ ...emptyWith(), clips })

describe('keyframes', () => {
  it('interpolates, holds at the ends and falls back without keys', () => {
    const keys = [{ t: 1, v: 0 }, { t: 3, v: 1 }]
    expect(sampleAt(densify(keys), 0)).toBe(0)
    expect(sampleAt(densify(keys), 2)).toBeCloseTo(0.5, 2)
    expect(sampleAt(densify(keys), 9)).toBe(1)
    expect(keyValue(clip({}), 'scale', 1, 1.5)).toBe(1.5)
  })

  it('stays on the same frame when a clip is split', () => {
    const c = clip({ duration: 4, keys: { x: [{ t: 0, v: 0 }, { t: 4, v: 1 }] } })
    expect(keyValue(shiftKeys(c, 2), 'x', 0, 0)).toBeCloseTo(0.5, 2)
  })
})

describe('cross-dissolve', () => {
  it('extends the outgoing clip under the incoming one', () => {
    const a = clip({ id: 'a', start: 0, duration: 3 }), b = clip({ id: 'b', start: 3, duration: 3, transitionIn: { type: 'dissolve', duration: 0.5 } })
    const [x] = applyDissolves([a, b])
    expect(x.duration).toBeCloseTo(3.5, 3)
  })
})

describe('copy and paste', () => {
  it('pastes at the playhead with a new id', () => {
    const c = clip({ id: 'a', start: 0, duration: 2 })
    const { project, ids } = pasteClips(withClips(c), [c], 5)
    expect(ids).toHaveLength(1)
    expect(ids[0]).not.toBe('a')
    expect(project.clips.find((x) => x.id === ids[0])!.start).toBeCloseTo(5, 3)
  })
})

describe('new commands', () => {
  it('ramps the speed in pieces and keeps the footage continuous', () => {
    const project = applyCommand(withClips(clip({ id: 'a', start: 0, duration: 8 })), { action: 'speed_ramp', target: 'a', preset: 'ramp-up' })
    expect(project.clips).toHaveLength(8)
    const sorted = [...project.clips].sort((a, b) => a.start - b.start)
    for (let i = 1; i < 8; i++) expect(sorted[i].in).toBeCloseTo(sorted[i - 1].in + sorted[i - 1].duration * sorted[i - 1].speed, 2)
  })
})

describe('HSL table', () => {
  it('leaves colours alone when nothing is set and writes a full .cube file', () => {
    const lut = hslLut(defaultGrade())
    expect(lut.length).toBeGreaterThanOrEqual(33 ** 3 * 3)
    expect(cubeText(lut).split('\n').filter((l) => /^[\d.]+ [\d.]+ [\d.]+$/.test(l))).toHaveLength(33 ** 3)
  })
})

describe('viral toolkit', () => {
  const base = () => withClips(clip({ id: 'a', start: 0, duration: 6 }))

  it('stacks small words around the hero word, behind the person', () => {
    const p = applyCommand(base(), { action: 'add_hero_title', text: 'If the VIDEOS', style: 'stack' })
    const titles = p.clips.filter((c) => c.type === 'text')
    expect(titles.map((c) => c.text!.content)).toEqual(['If', 'the', 'VIDEOS'])
    expect(titles.every((c) => c.behind && c.trackId !== 'v1')).toBe(true)
    expect(new Set(titles.map((c) => c.trackId)).size).toBe(3)
  })

  it('puts a masked copy of the video over a title that goes behind an object', () => {
    const p = applyCommand(base(), { action: 'add_hero_title', text: 'WAIT', style: 'mega', behind: 'object', start: 1, duration: 2 })
    const cover = p.clips.find((c) => c.name === 'Object cover')!
    const title = p.clips.find((c) => c.type === 'text')!
    expect(cover.mask && cover.audio.muted).toBeTruthy()
    const at = (id: string) => p.tracks.findIndex((t) => t.id === id)
    expect(at(cover.trackId)).toBeGreaterThan(at(title.trackId))
    expect([cover.start, cover.duration, cover.in]).toEqual([1, 2, 1])
  })

  it('applies every style pack, twice, without piling up titles', () => {
    for (const pack of STYLE_PACKS) {
      const once = applyCommand(base(), { action: 'apply_style_pack', pack: pack.id, format: true, sfx: false })
      const twice = applyCommand(once, { action: 'apply_style_pack', pack: pack.id, format: true, sfx: false })
      expect(twice.clips.length, pack.id).toBe(once.clips.length)
    }
  })
})

describe('audio-only pass', () => {
  it('draws nothing, even with a title behind the person', () => {
    let p = withClips(clip({ id: 'a', mediaId: 'med_1', subject: { previewMediaId: 'med_2', matteMediaId: 'med_2', from: 0, to: 4, model: 't' } }))
    p = applyCommand(p, { action: 'add_hero_title', text: 'HI', style: 'mega' })
    const media = (id: string) => ({ id, kind: id === 'med_2' ? 'matte' : 'video', url: `/files/media/${id}/original.mp4`, width: 640, height: 360, duration: 4, hasAudio: true, hasVideo: true, name: 'a.mp4', mime: 'video/mp4' }) as MediaAsset
    const opts = ExportOptionsSchema.parse({ preset: 't', width: 640, height: 360, fps: 30, codec: 'h264', container: 'mp4', videoBitrate: 0, crf: 20, audioBitrate: 128, burnCaptions: false, range: null })
    const plan = planRender(p, opts, '/tmp', media, undefined, { audioOnly: true })
    expect(plan.filterGraph).not.toMatch(/overlay|\[base\]|:v:0\]/)
  })
})

describe('pack choices', () => {
  const sinhala = () => ({ ...withClips(clip({ id: 'a' })), captions: { language: 'si', provider: null, visible: true, style: defaultCaptionStyle(), cues: [{ id: 'q', start: 0, end: 2, text: 'ඔයාලා' }] } })

  it('gives Sinhala captions a Sinhala font, behind the head when asked', () => {
    const p = applyCommand(sinhala(), { action: 'apply_style_pack', pack: 'viral-talking-head', sfx: false, captionsBehind: true, blur: true })
    expect(p.captions!.style.font).toBe('AF Sigiri')
    expect(p.captions!.style.behind).toBeTruthy()
    expect(p.clips.find((c) => c.id === 'a')!.backdrop?.blur).toBeGreaterThan(0)
  })

  it('changes the caption style from one pack to the next', () => {
    const styles = STYLE_PACKS.map((s) => s.caption)
    const a = applyCommand(sinhala(), { action: 'apply_style_pack', pack: 'behind-head', sfx: false })
    const b = applyCommand(a, { action: 'apply_style_pack', pack: 'apple-glow', sfx: false })
    expect(b.captions!.style.preset).not.toBe(a.captions!.style.preset)
    expect(new Set(styles).size).toBe(styles.length)
  })
})
