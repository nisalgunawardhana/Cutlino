// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand, describeCommand, dryRun, isJobCommand, parseCommands, type Command } from '../shared/commands'
import { projectDuration } from '../shared/timeline'
import { defaultCaptionStyle } from '../shared/presets'
import { emptyProject, type Cue, type MediaAsset, type Project } from '../shared/types'
import { SFX } from '../shared/sfx'
import { HOOK_TEMPLATES, STYLE_PACKS } from '../shared/hooks'
import { LAYER_PRESETS } from '../shared/layers'

/**
 * “Golden” answers: the command lists the assistant is instructed to produce for typical requests (see server/ai/assistant.ts).
 * They prove every command the prompt documents parses against the schema and applies to a realistic project — the same
 * validation path real Gemini output goes through (parseCommands → dryRun). Live model behaviour is checked by scripts/smoke-assistant.ts.
 */
const vid: MediaAsset = { id: 'a', name: 'a.mp4', kind: 'video', mime: 'video/mp4', size: 1, duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null }
const sfxMedia = SFX.map((s): MediaAsset => ({ ...vid, id: `sfx_${s.id}`, name: `${s.id}.wav`, kind: 'audio', hasVideo: false, duration: 1.2, meta: { sfx: s.id } }))
const media = Object.fromEntries([vid, ...sfxMedia].map((m) => [m.id, m]))
const ctx = { media }

const cue = (id: string, t0: number, text: string): Cue => { let t = t0; const words = text.split(' ').map((w) => { const x = { text: w, start: t, end: t + 0.4 }; t += 0.5; return x }); return { id, start: t0, end: t - 0.1, text, words } }
function fixture(): Project {
  let p = emptyProject('Fixture', { width: 1920, height: 1080 })
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
  p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, ctx)
  return { ...p, captions: { language: 'en', provider: 'test', visible: true, style: defaultCaptionStyle(), wordTiming: 'word', cues: [cue('q1', 0, 'So um this is a free giveaway'), cue('q2', 6, 'you can win 500 dollars today'), cue('q3', 12, 'uh stop scrolling and watch this')] } }
}
const run = (raw: unknown[], p = fixture()) => {
  const { commands, errors } = parseCommands(raw)
  const r = dryRun(p, commands, ctx)
  return { commands, errors, runErrors: r.errors.filter(Boolean), project: r.project }
}
const clipId = () => fixture().clips[0].id

const GOLDEN: Record<string, (id: string) => unknown[]> = {
  'Make this suitable for TikTok and follow my face': (id) => [{ action: 'make_vertical', target: id, platform: 'tiktok', subject: 'face', smooth: 'normal' }],
  'Remove the ums and uhs': () => [{ action: 'remove_fillers' }],
  'Also cut “like” and “you know”': () => [{ action: 'remove_fillers', soft: true, words: ['basically'] }],
  'Delete the words “free giveaway” from the video': () => [{ action: 'delete_words', words: [{ cue: 'q1', from: 5, to: 6 }] }],
  'Add a hook that says STOP scrolling with a whoosh': () => [{ action: 'add_hook', text: 'STOP scrolling!', template: HOOK_TEMPLATES[0].id, sfx: 'whoosh' }],
  'Add a soft dark gradient at the bottom so captions are readable': () => [{ action: 'add_layer', preset: LAYER_PRESETS[0].id }],
  'Tint the video pink to blue with a soft-light blend': () => [{ action: 'add_layer', settings: { from: '#ff3d8b', to: '#2563eb', angle: 135, fromAlpha: 0.5, toAlpha: 0.5, blend: 'softlight', opacity: 0.8 } }],
  'Highlight the keywords in yellow and add emojis': () => [{ action: 'highlight_keywords', perCue: 1, color: '#ffe600', scale: 1.15 }, { action: 'add_emojis', density: 0.6 }],
  'Make the caption box pink with round corners': () => [{ action: 'set_caption_style', preset: 'pill-pink', settings: { boxRadius: 40, boxColor: '#ff3d8b' } }],
  'Add a pop sound at 3 seconds and a whoosh on every cut': () => [{ action: 'add_sfx', sound: 'pop', at: 3 }, { action: 'cut_ranges', ranges: [{ start: 8, end: 9 }] }, { action: 'add_cut_sfx', sound: 'whoosh' }],
  'Clean up the voice': () => [{ action: 'set_audio', target: 'all_audio', settings: { voiceClean: 0.8, leveler: true, enhanceVoice: true } }],
  'Make a viral short': () => [{ action: 'apply_style_pack', pack: STYLE_PACKS[0].id, hookText: 'You won’t believe this' }, { action: 'jump_cut_zoom', amount: 1.08 }, { action: 'remove_silence', minSilence: 0.4, pad: 0.08, zoom: 1.08 }],
  'Generate captions and keep the ums': () => [{ action: 'generate_captions', language: 'auto', verbatim: true }],
}

describe('assistant golden command lists', () => {
  for (const [request, make] of Object.entries(GOLDEN)) {
    it(request, () => {
      const r = run(make(clipId()))
      expect(r.errors, 'schema errors').toEqual([])
      expect(r.runErrors, 'apply errors').toEqual([])
      expect(r.commands.length).toBeGreaterThan(0)
      for (const c of r.commands) expect(describeCommand(c, fixture()).length).toBeGreaterThan(5)
    })
  }

  it('remove_fillers shortens the video and cleans the transcript', () => {
    const before = projectDuration(fixture())
    const r = run(GOLDEN['Remove the ums and uhs'](''))
    expect(projectDuration(r.project)).toBeLessThan(before - 0.8)
    expect(r.project.captions!.cues.map((q) => q.text)).toEqual(['So this is a free giveaway', 'you can win 500 dollars today', 'stop scrolling and watch this'])
  })
  it('keywords + emoji land on the captions', () => {
    const r = run(GOLDEN['Highlight the keywords in yellow and add emojis']('') )
    expect(r.project.captions!.style.keywordColor).toBe('#ffe600')
    expect(r.project.captions!.cues.some((q) => q.words!.some((w) => w.key))).toBe(true)
    expect(r.project.captions!.cues.some((q) => q.emoji)).toBe(true)
  })
  it('job commands are recognised as jobs, pure ones are not', () => {
    const { commands } = parseCommands([...GOLDEN['Make this suitable for TikTok and follow my face'](clipId()), ...GOLDEN['Generate captions and keep the ums']('')])
    expect(commands.every(isJobCommand)).toBe(true)
    expect(parseCommands(GOLDEN['Remove the ums and uhs']('')).commands.some(isJobCommand)).toBe(false)
  })
  it('rejects invented actions and out-of-range values (the model cannot smuggle things in)', () => {
    const { commands, errors } = parseCommands([
      { action: 'run_shell', cmd: 'rm -rf /' },
      { action: 'make_vertical', platform: 'myspace' },
      { action: 'highlight_keywords', perCue: 9 },
      { action: 'add_emojis', density: 5 },
      { action: 'set_audio', target: 'all_audio', settings: { voiceClean: 3 } },
      { action: 'delete_words', words: [{ cue: 'q1', from: -1, to: 2 }] },
    ])
    expect(commands).toHaveLength(0); expect(errors).toHaveLength(6)
  })
  it('semantic errors surface from dryRun instead of corrupting the project', () => {
    const p = emptyProject('empty')   // no captions
    const r = dryRun(p, parseCommands([{ action: 'remove_fillers' }, { action: 'add_emojis' }, { action: 'delete_words', words: [{ cue: 'x', from: 0, to: 0 }] }]).commands as Command[], ctx)
    expect(r.errors.every(Boolean)).toBe(true)
    expect(r.project).toBe(p)
  })
})
