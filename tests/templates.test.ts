import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { ALL_PARTS, TemplateSchema, applyTemplate, captureTemplate, describeCapture } from '../shared/templates'
import { projectDuration, clipEnd } from '../shared/timeline'
import { defaultCaptionStyle } from '../shared/presets'
import { emptyProject, type MediaAsset, type Project } from '../shared/types'
import { groupWhisperWords } from '../server/ai/transcribe'

const vid = (id: string, duration: number): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', mime: 'video/mp4', size: 1, duration, width: 1080, height: 1920, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null })
const sfx = (id: string, which: string): MediaAsset => ({ ...vid(id, 0.8), name: `${which}.wav`, kind: 'audio', hasVideo: false, meta: { sfx: which } })
const media = { a: vid('a', 20), b: vid('b', 8), s1: sfx('s1', 'whoosh'), s2: sfx('s2', 'impact') }

function styled(): Project {
  let p = emptyProject('A', { width: 1080, height: 1920 })
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, { media })
  p = applyCommand(p, { action: 'apply_preset', target: 'all_video', preset: 'studio-clean' }, { media })
  p = applyCommand(p, { action: 'add_hook', text: 'STOP scrolling!', template: 'big-question' }, { media })
  p = applyCommand(p, { action: 'add_layer', preset: 'bottom-shade' }, { media })
  p = applyCommand(p, { action: 'add_sfx', sound: 'whoosh', at: 5 }, { media })
  p = applyCommand(p, { action: 'add_sfx', sound: 'impact', at: 12 }, { media })
  p = { ...p, captions: { language: 'en', provider: null, visible: true, cues: [], style: { ...defaultCaptionStyle(), preset: 'pill-pink', box: true, boxColor: '#ff3d8b', size: 61 } } }
  return p
}
const target = (): Project => {
  let p = emptyProject('B', { width: 1920, height: 1080 })
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'b' }, { media })
  return p
}

describe('templates', () => {
  it('captures captions, grade, titles, layers and sounds', () => {
    const p = styled()
    const sum = describeCapture(p, media)
    expect(sum.captions).toBe(true); expect(sum.titles).toBe(1); expect(sum.layers).toBeGreaterThanOrEqual(1); expect(sum.sfx).toBe(2)
    const t = captureTemplate(p, media, 'Pink promo')
    expect(TemplateSchema.safeParse(t).success).toBe(true)
    expect(t.captions?.boxColor).toBe('#ff3d8b'); expect(t.grade?.preset).toBe('studio-clean'); expect(t.format).toBe(null)
    expect(t.clips.filter((c) => c.kind === 'sfx').map((c) => c.sfx).sort()).toEqual(['impact', 'whoosh'])
    // survives a JSON round trip (that is how it is stored)
    expect(TemplateSchema.safeParse(JSON.parse(JSON.stringify(t))).success).toBe(true)
  })
  it('only captures what is ticked', () => {
    const t = captureTemplate(styled(), media, 'x', { ...ALL_PARTS, titles: false, sfx: false, layers: false })
    expect(t.clips).toHaveLength(0); expect(t.captions).not.toBeNull()
  })
  it('re-applies everything to a different project and re-fits timing to its length', () => {
    const t = captureTemplate(styled(), media, 'Pink promo')
    const { project, applied, skipped } = applyTemplate(target(), t, media)
    expect(project.captions!.style.boxColor).toBe('#ff3d8b')
    expect(project.clips.find((c) => c.type === 'video')!.grade.preset).toBe('studio-clean')
    const layer = project.clips.find((c) => c.type === 'background' && c.trackId.startsWith('layer'))!
    expect(layer.duration).toBeCloseTo(projectDuration(target()), 1)          // full-length layer follows the new video length
    expect(project.clips.some((c) => c.type === 'text')).toBe(true)
    expect(project.clips.filter((c) => c.name.startsWith('SFX ·')).length).toBe(1) // the sound at 12 s is past the end of the 8 s clip
    expect(skipped.join(' ')).toMatch(/after the end/)
    expect(applied.join(' ')).toMatch(/caption style/)
    for (const c of project.clips) expect(clipEnd(c)).toBeLessThanOrEqual(projectDuration(project) + 0.05 + 1.0)
  })
  it('can replace the title text and skip parts', () => {
    const t = captureTemplate(styled(), media, 'x')
    const { project } = applyTemplate(target(), t, media, { titleText: 'WIN 500$', parts: { captions: false, grade: false, layers: false, sfx: false } })
    expect(project.clips.find((c) => c.type === 'text')!.text!.content).toBe('WIN 500$')
    expect(project.captions).toBeNull()
    expect(project.clips.some((c) => c.type === 'background')).toBe(false)
  })
  it('applying twice does not stack duplicate layers or titles', () => {
    const t = captureTemplate(styled(), media, 'x')
    const once = applyTemplate(target(), t, media).project
    const twice = applyTemplate(once, t, media).project
    expect(twice.clips.length).toBe(once.clips.length)
  })
  it('sets the platform format and creates an empty caption track so the style survives “generate”', () => {
    const p = { ...styled(), settings: { ...styled().settings, platform: 'tiktok' } }
    const t = captureTemplate(p, media, 'x')
    const { project } = applyTemplate(target(), t, media)
    expect(project.settings.width).toBe(1080); expect(project.settings.height).toBe(1920)
    expect(project.captions!.cues).toHaveLength(0)
  })
})

describe('whisper.cpp word grouping', () => {
  it('rebuilds phrases and word timings from one-entry-per-word output', () => {
    const segs = groupWhisperWords([
      { from: 0, to: 300, text: ' So' }, { from: 320, to: 500, text: ' um' }, { from: 520, to: 900, text: ' this' }, { from: 900, to: 1200, text: ' is' }, { from: 1200, to: 1700, text: ' great.' },
      { from: 3000, to: 3400, text: ' Next' }, { from: 3400, to: 3600, text: '[MUSIC]' },
    ])
    expect(segs).toHaveLength(2)
    expect(segs[0].text).toBe('So um this is great.')
    expect(segs[0].words!.map((w) => w.text)).toEqual(['So', 'um', 'this', 'is', 'great.'])
    expect(segs[0].words![1].start).toBeCloseTo(0.32, 3)
    expect(segs[1].text).toBe('Next')
  })
  it('glues sub-word pieces (no leading space) onto the previous word', () => {
    const segs = groupWhisperWords([{ from: 0, to: 200, text: ' Colo' }, { from: 200, to: 400, text: 'mbo' }, { from: 450, to: 700, text: ' today' }])
    expect(segs[0].words!.map((w) => w.text)).toEqual(['Colombo', 'today'])
  })
})
