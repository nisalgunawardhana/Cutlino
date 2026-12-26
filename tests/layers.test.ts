// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand, parseCommands } from '../shared/commands'
import { LAYER_GROUPS, LAYER_PRESETS, layerSettings } from '../shared/layers'
import { BackgroundSpecSchema, BlendModeSchema, CaptionStyleSchema, emptyProject, type MediaAsset } from '../shared/types'
import { CAPTION_PRESETS } from '../shared/presets'
import { projectDuration } from '../shared/timeline'

const media = (id: string): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', mime: 'video/mp4', size: 1, duration: 12, width: 1080, height: 1920, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null })
const ctx = { media: { a: media('a') } }
const withVideo = () => applyCommand(emptyProject('t', { width: 1080, height: 1920 }), { action: 'add_media_clip', mediaId: 'a' }, ctx)

describe('colour / gradient layers', () => {
  it('every layer preset is valid', () => {
    expect(new Set(LAYER_PRESETS.map((p) => p.id)).size).toBe(LAYER_PRESETS.length)
    for (const p of LAYER_PRESETS) { expect(BackgroundSpecSchema.safeParse(p.spec).success, p.id).toBe(true); expect(BlendModeSchema.safeParse(p.blend).success, p.id).toBe(true) }
  })
  it('every preset appears in exactly one group of the panel', () => {
    expect(LAYER_GROUPS.flatMap((g) => g.ids).sort()).toEqual(LAYER_PRESETS.map((p) => p.id).sort())
  })
  it('duplicating or re-using a look reproduces it, not the blank layer defaults', () => {
    for (const preset of LAYER_PRESETS) {
      const p = applyCommand(withVideo(), { action: 'add_layer', settings: layerSettings(preset) }, ctx)
      const c = p.clips.find((x) => x.type === 'background')!
      expect(c.background, preset.id).toMatchObject({ fromAlpha: 1, toAlpha: 1, stop: 1, ...preset.spec })
      expect(c.blend).toBe(preset.blend)
    }
  })
  it('add_layer spans the video by default, below the overlay track, with blend + strength', () => {
    const p = applyCommand(withVideo(), { action: 'add_layer', preset: 'sunset-wash' }, ctx)
    const l = p.clips.find((c) => c.type === 'background')!
    expect(l.start).toBe(0); expect(l.duration).toBeCloseTo(projectDuration(withVideo())); expect(l.blend).toBe('softlight'); expect(l.transform.opacity).toBeCloseTo(0.7)
    const ids = p.tracks.map((t) => t.id)
    expect(ids.indexOf('layer')).toBeGreaterThan(ids.indexOf('v2')); expect(ids.indexOf('layer')).toBeLessThan(ids.indexOf('v3'))
  })
  it('overlapping layers use separate tracks; timed layers can share one', () => {
    let p = applyCommand(withVideo(), { action: 'add_layer', preset: 'bottom-shade' }, ctx)
    p = applyCommand(p, { action: 'add_layer', preset: 'light-leak' }, ctx)
    expect(p.clips.filter((c) => c.type === 'background').map((c) => c.trackId)).toEqual(['layer', 'layer2'])
    let q = applyCommand(withVideo(), { action: 'add_layer', preset: 'dim', start: 0, duration: 3 }, ctx)
    q = applyCommand(q, { action: 'add_layer', preset: 'dim', start: 5, duration: 3 }, ctx)
    expect(new Set(q.clips.filter((c) => c.type === 'background').map((c) => c.trackId)).size).toBe(1)
  })
  it('set_layer edits colours, alphas, blend and strength, and converts solid backgrounds', () => {
    let p = applyCommand(withVideo(), { action: 'add_background', start: 0, duration: 5, background: { kind: 'solid', color: '#ff0000' } }, ctx)
    const id = p.clips.find((c) => c.type === 'background')!.id
    p = applyCommand(p, { action: 'set_layer', target: id, settings: { to: '#0000ff', toAlpha: 0.2, blend: 'multiply', opacity: 0.4, shape: 'radial', radius: 0.7 } }, ctx)
    const c = p.clips.find((x) => x.id === id)!
    expect(c.background).toMatchObject({ kind: 'gradient', from: '#ff0000', to: '#0000ff', toAlpha: 0.2, shape: 'radial', radius: 0.7 }); expect(c.blend).toBe('multiply'); expect(c.transform.opacity).toBeCloseTo(0.4)
    expect(() => applyCommand(p, { action: 'set_layer', target: p.clips[0].id, settings: { opacity: 0.5 } }, ctx)).toThrow(/layer/i)
  })
  it('validates input and unknown presets', () => {
    expect(() => applyCommand(withVideo(), { action: 'add_layer', preset: 'nope' }, ctx)).toThrow(/Unknown layer preset/)
    const r = parseCommands([{ action: 'add_layer', settings: { blend: 'multiply', fromAlpha: 0.5 } }, { action: 'add_layer', settings: { blend: 'bogus' } }, { action: 'add_layer', settings: { stop: 0 } }])
    expect(r.commands.length).toBe(1); expect(r.errors.length).toBe(2)
  })
})

describe('caption detail fields', () => {
  it('presets stay valid and the new fine-tuning fields round-trip', () => {
    for (const c of CAPTION_PRESETS) expect(CaptionStyleSchema.safeParse(c.style).success, c.id).toBe(true)
    expect(CAPTION_PRESETS.length).toBeGreaterThanOrEqual(45)
    let p = withVideo(); p = { ...p, captions: { language: 'en', provider: null, visible: true, style: CAPTION_PRESETS[0].style, cues: [] } }
    p = applyCommand(p, { action: 'set_caption_style', settings: { letterSpacing: 4, shadowColor: '#ff3d8b', boxPadding: 18, highlightScale: 1.2, positionX: -0.1, glow: 20, glowColor: '#22d3ff' } }, ctx)
    expect(p.captions!.style).toMatchObject({ letterSpacing: 4, boxPadding: 18, highlightScale: 1.2, positionX: -0.1, glow: 20 })
    expect(parseCommands([{ action: 'set_caption_style', settings: { boxPadding: 500 } }]).errors.length).toBe(1)
  })
})
