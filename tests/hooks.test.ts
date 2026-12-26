// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { applyCommand, parseCommands } from '../shared/commands'
import { projectDuration, clipEnd } from '../shared/timeline'
import { CAPTION_PRESETS, COLOR_PRESETS, FONT_FAMILIES, LIGHTING_PRESETS } from '../shared/presets'
import { AUTOCUT_LEVELS, HOOK_TEMPLATES, STYLE_PACKS } from '../shared/hooks'
import { CaptionStyleSchema, ColorGradeSchema, TextStyleSchema, defaultGrade, defaultTextStyle, emptyProject, type MediaAsset } from '../shared/types'
import { platformById } from '../shared/formats'

const media = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, name: `${id}.mp4`, kind: 'video', mime: 'video/mp4', size: 1, duration: 20, width: 1080, height: 1920, fps: 30, hasAudio: true, hasVideo: true, rotation: 0,
  createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null, ...over,
})
const ctx = { media: { a: media('a') } }
const withVideo = () => {
  let p = emptyProject('t', { width: 1080, height: 1920 })
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
  p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, ctx)
  return p
}

describe('preset catalogues', () => {
  it('has unique ids and valid values', () => {
    for (const list of [COLOR_PRESETS, LIGHTING_PRESETS, CAPTION_PRESETS, HOOK_TEMPLATES, STYLE_PACKS]) expect(new Set(list.map((x) => x.id)).size).toBe(list.length)
    for (const c of COLOR_PRESETS) expect(ColorGradeSchema.safeParse({ ...defaultGrade(), ...c.grade }).success, c.id).toBe(true)
    for (const l of LIGHTING_PRESETS) expect(ColorGradeSchema.safeParse({ ...defaultGrade(), ...l.grade }).success, l.id).toBe(true)
    for (const c of CAPTION_PRESETS) expect(CaptionStyleSchema.safeParse(c.style).success, c.id).toBe(true)
    for (const h of HOOK_TEMPLATES) expect(TextStyleSchema.safeParse({ ...defaultTextStyle(), ...h.style }).success, h.id).toBe(true)
  })
  it('every font used is registered and present on disk', () => {
    const fonts = new Map(FONT_FAMILIES.map((f) => [f.family, f.file]))
    const used = new Set([...CAPTION_PRESETS.map((c) => c.style.font), ...HOOK_TEMPLATES.map((h) => h.style.font!)])
    for (const f of used) { expect(fonts.has(f), f).toBe(true); expect(existsSync(resolve(__dirname, '../fonts', fonts.get(f)!)), f).toBe(true) }
  })
  it('style packs and auto-cut levels reference real things', () => {
    for (const p of STYLE_PACKS) {
      expect(COLOR_PRESETS.some((c) => c.id === p.color), p.id).toBe(true)
      expect(LIGHTING_PRESETS.some((c) => c.id === p.light), p.id).toBe(true)
      expect(CAPTION_PRESETS.some((c) => c.id === p.caption), p.id).toBe(true)
      expect(HOOK_TEMPLATES.some((c) => c.id === p.hook), p.id).toBe(true)
      if (p.platform) expect(platformById(p.platform), p.id).toBeTruthy()
    }
    expect(AUTOCUT_LEVELS.length).toBe(3)
  })
})

describe('add_hook', () => {
  it('adds a titled text clip, punches in the opening and adds a flash', () => {
    const p = applyCommand(withVideo(), { action: 'add_hook', text: 'STOP scrolling!', template: 'stop-scrolling' }, ctx)
    const t = p.clips.find((c) => c.name.startsWith('Hook · '))!
    expect(t.text!.content).toBe('STOP scrolling!'); expect(t.start).toBe(0)
    const vids = p.clips.filter((c) => c.type === 'video' && c.mediaId).sort((a, b) => a.start - b.start)
    expect(vids.length).toBe(2)
    expect(vids[0].transform.scale).toBeCloseTo(1.1); expect(clipEnd(vids[0])).toBeCloseTo(t.duration)
    expect(vids[1].transform.scale).toBe(1); expect(vids[1].in).toBeCloseTo(vids[0].duration)
    expect(p.clips.some((c) => c.name === 'Hook flash')).toBe(true)
    expect(projectDuration(p)).toBeCloseTo(20)
  })
  it('replaces a previous hook instead of stacking', () => {
    let p = applyCommand(withVideo(), { action: 'add_hook', text: 'One', template: 'clean-bold' }, ctx)
    p = applyCommand(p, { action: 'add_hook', text: 'Two', template: 'clean-bold' }, ctx)
    expect(p.clips.filter((c) => c.name.startsWith('Hook · ')).map((c) => c.text!.content)).toEqual(['Two'])
    expect(p.clips.filter((c) => c.type === 'video' && c.mediaId).length).toBe(2) // no extra splits, no compounding zoom
  })
  it('rejects unknown templates', () => { expect(() => applyCommand(withVideo(), { action: 'add_hook', text: 'x', template: 'nope' }, ctx)).toThrow(/Unknown hook template/) })
})

describe('add_teaser', () => {
  it('copies a moment to the start and shifts everything later', () => {
    const p0 = withVideo()
    const p = applyCommand(p0, { action: 'add_teaser', from: 8, duration: 2, flash: false }, ctx)
    expect(projectDuration(p)).toBeCloseTo(22)
    const v = p.clips.filter((c) => c.type === 'video').sort((a, b) => a.start - b.start)
    expect(v[0]).toMatchObject({ start: 0, duration: 2 }); expect(v[0].in).toBeCloseTo(8)
    expect(v[1].start).toBeCloseTo(2); expect(v[1].in).toBeCloseTo(0)
    const a = p.clips.filter((c) => c.type === 'audio').sort((x, y) => x.start - y.start)
    expect(a.length).toBe(2); expect(a[0].in).toBeCloseTo(8); expect(a[0].group).toBe(v[0].group); expect(a[0].group).not.toBe(v[1].group)
  })
  it('copies and shifts captions', () => {
    let p = withVideo()
    p = { ...p, captions: { language: 'en', provider: null, visible: true, style: CAPTION_PRESETS[0].style, cues: [{ id: 'c1', start: 7, end: 9, text: 'hello there' }] } }
    p = applyCommand(p, { action: 'add_teaser', from: 8, duration: 2, flash: false }, ctx)
    expect(p.captions!.cues.map((c) => [c.start, c.end, c.text])).toEqual([[0, 1, 'hello there'], [9, 11, 'hello there']])
  })
  it('refuses a start past the end', () => { expect(() => applyCommand(withVideo(), { action: 'add_teaser', from: 50, duration: 2 }, ctx)).toThrow() })
})

describe('jump_cut_zoom', () => {
  it('alternates scale across consecutive cuts and resets with amount 1', () => {
    let p = withVideo()
    p = applyCommand(p, { action: 'cut_ranges', ranges: [{ start: 3, end: 4 }, { start: 8, end: 9 }] }, ctx)
    p = applyCommand(p, { action: 'jump_cut_zoom', amount: 1.1 }, ctx)
    const v = p.clips.filter((c) => c.type === 'video').sort((a, b) => a.start - b.start)
    expect(v.map((c) => c.transform.scale)).toEqual([1, 1.1, 1])
    p = applyCommand(p, { action: 'jump_cut_zoom', amount: 1 }, ctx)
    expect(p.clips.filter((c) => c.type === 'video').every((c) => c.transform.scale === 1)).toBe(true)
  })
})

describe('apply_style_pack', () => {
  it('applies colour, light, caption style and hook; captions style survives before transcription', () => {
    const p = applyCommand(withVideo(), { action: 'apply_style_pack', pack: 'viral-talking-head' }, ctx)
    const v = p.clips.find((c) => c.type === 'video')!
    expect(v.grade.preset).toBe('tiktok-vivid'); expect(v.grade.glow).toBeGreaterThan(0)
    expect(p.captions!.style.preset).toBe('hormozi'); expect(p.captions!.cues).toEqual([])
    expect(p.clips.some((c) => c.name.startsWith('Hook · '))).toBe(true)
  })
  it('honours toggles', () => {
    const p = applyCommand(withVideo(), { action: 'apply_style_pack', pack: 'sinhala-viral', hook: false, captions: false }, ctx)
    expect(p.captions).toBeNull(); expect(p.clips.some((c) => c.name.startsWith('Hook · '))).toBe(false)
  })
  it('validates through parseCommands', () => {
    const r = parseCommands([{ action: 'add_hook', text: 'x', punchIn: 2 }, { action: 'remove_silence', zoom: 1.1, pad: 0.05 }, { action: 'add_teaser', from: 3, duration: 2 }])
    expect(r.commands.length).toBe(2); expect(r.errors.length).toBe(1)
  })
})

// ───────────────────────── sound effects ─────────────────────────
import { SFX } from '../shared/sfx'
import { fitFontSize } from '../shared/textfit'
const sfxMedia = Object.fromEntries(SFX.map((s) => [`sfx_${s.id}`, media(`sfx_${s.id}`, { kind: 'audio', hasVideo: false, width: 0, height: 0, duration: 0.9, meta: { sfx: s.id } })]))
const sctx = { media: { a: media('a'), ...sfxMedia } }
const sVideo = () => {
  let p = emptyProject('t', { width: 1080, height: 1920 })
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, sctx)
  return applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, sctx)
}
const sfxClips = (p: ReturnType<typeof sVideo>) => p.clips.filter((c) => c.name.startsWith('SFX · ')).sort((a, b) => a.start - b.start)

describe('sound effects', () => {
  it('add_sfx lands the hit on the requested time, on a dedicated SFX track', () => {
    const p = applyCommand(sVideo(), { action: 'add_sfx', sound: 'whoosh', at: 5 }, sctx)
    const c = sfxClips(p)[0]
    expect(c.trackId).toBe('sfx'); expect(c.audio.role).toBe('sfx'); expect(c.start).toBeCloseTo(5 - SFX.find((s) => s.id === 'whoosh')!.lead)
    expect(p.tracks.find((t) => t.id === 'sfx')).toMatchObject({ kind: 'audio', name: 'SFX' })
  })
  it('overlapping effects move to a second SFX track instead of being pushed later', () => {
    let p = applyCommand(sVideo(), { action: 'add_sfx', sound: 'pop', at: 5 }, sctx)
    p = applyCommand(p, { action: 'add_sfx', sound: 'pop', at: 5.1 }, sctx)
    expect(sfxClips(p).map((c) => c.trackId)).toEqual(['sfx', 'sfx2']); expect(sfxClips(p)[1].start).toBeCloseTo(5.1)
  })
  it('add_cut_sfx marks real cuts but not continuous splits', () => {
    let p = sVideo()
    p = applyCommand(p, { action: 'split', target: p.clips[0].id, at: 2 }, sctx) // continuous: no cut
    p = applyCommand(p, { action: 'cut_ranges', ranges: [{ start: 6, end: 7 }, { start: 12, end: 13 }] }, sctx) // two real cuts
    p = applyCommand(p, { action: 'add_cut_sfx', sound: 'swipe' }, sctx)
    expect(sfxClips(p).length).toBe(2)
    expect(sfxClips(p).map((c) => c.start + 0.12)).toEqual([expect.closeTo(6, 1), expect.closeTo(11, 1)])
    // idempotent
    expect(sfxClips(applyCommand(p, { action: 'add_cut_sfx', sound: 'swipe' }, sctx)).length).toBe(2)
  })
  it('add_hook plays its template sound when the library is loaded, stays silent otherwise, and honours "none"', () => {
    expect(sfxClips(applyCommand(sVideo(), { action: 'add_hook', text: 'Hi', template: 'stop-scrolling' }, sctx)).map((c) => c.name)).toEqual(['SFX · Impact'])
    expect(sfxClips(applyCommand(withVideo(), { action: 'add_hook', text: 'Hi', template: 'stop-scrolling' }, ctx)).length).toBe(0)
    expect(sfxClips(applyCommand(sVideo(), { action: 'add_hook', text: 'Hi', sfx: 'none' }, sctx)).length).toBe(0)
    expect(() => applyCommand(withVideo(), { action: 'add_hook', text: 'Hi', sfx: 'pop' }, ctx)).toThrow(/not loaded/)
    expect(() => applyCommand(sVideo(), { action: 'add_sfx', sound: 'nope', at: 1 }, sctx)).toThrow(/Unknown sound/)
  })
  it('teaser adds a whoosh at the join; style pack can turn sounds off', () => {
    const t = applyCommand(sVideo(), { action: 'add_teaser', from: 8, duration: 2 }, sctx)
    expect(sfxClips(t).map((c) => c.name)).toEqual(['SFX · Whoosh'])
    expect(sfxClips(applyCommand(sVideo(), { action: 'apply_style_pack', pack: 'viral-talking-head', sfx: false }, sctx)).length).toBe(0)
    expect(sfxClips(applyCommand(sVideo(), { action: 'apply_style_pack', pack: 'viral-talking-head' }, sctx)).length).toBe(1)
  })
})

describe('keyword titles', () => {
  it('fitFontSize shrinks long words and caps short ones', () => {
    expect(fitFontSize('GIVEAWAY', 'Bebas Neue', 1080)).toBeGreaterThan(300)
    expect(fitFontSize('GIVEAWAY', 'Bebas Neue', 1080)).toBeLessThan(400)
    expect(fitFontSize('A', 'Bebas Neue', 1080)).toBe(400)
    expect(fitFontSize('EXTRAORDINARILY LONG', 'Bebas Neue', 1080)).toBeLessThan(fitFontSize('SHORT', 'Bebas Neue', 1080))
  })
  it('outline templates recolour via the colour option and auto-fit the text', () => {
    const p = applyCommand(withVideo(), { action: 'add_hook', text: 'LINKEDIN', template: 'outline-blue', color: '#ff0000' }, ctx)
    const t = p.clips.find((c) => c.name.startsWith('Hook · '))!.text!.style
    expect(t.color).toBe('#ff0000'); expect(t.outlineColor).toBe('#ffffff'); expect(t.outlineWidth).toBeGreaterThan(10); expect(t.size).toBeLessThan(420)
    const g = applyCommand(withVideo(), { action: 'add_hook', text: 'GIVEAWAY', template: 'glow-title', color: '#00ffaa' }, ctx).clips.find((c) => c.name.startsWith('Hook · '))!.text!.style
    expect(g.glowColor).toBe('#00ffaa'); expect(g.color).toBe('#ffffff')
  })
})
