// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand, describeCommand, parseCommands } from '../shared/commands'
import { projectDuration } from '../shared/timeline'
import { detectFillers, normWord, pickKeywords, planEmojis, suggestEmoji, wordRanges } from '../shared/transcript'
import { emojiFileName } from '../shared/emoji'
import { defaultCaptionStyle } from '../shared/presets'
import { emptyProject, type Cue, type MediaAsset, type Project } from '../shared/types'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const media = (id: string): MediaAsset => ({ id, name: `${id}.mp4`, kind: 'video', mime: 'video/mp4', size: 1, duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: true, hasVideo: true, rotation: 0, createdAt: '', folder: 'All media', url: '', thumbUrl: null, proxyUrl: null, waveformUrl: null })
const ctx = { media: { a: media('a') } }

/** "So um this is uh a free giveaway" spoken with exact word timings, 0.5 s per word, 0.1 s gaps. */
function cue(id: string, t0: number, text: string): Cue {
  let t = t0
  const words = text.split(' ').map((w) => { const x = { text: w, start: t, end: t + 0.5 }; t += 0.6; return x })
  return { id, start: t0, end: t - 0.1, text, words }
}
function project(cues: Cue[]): Project {
  let p = emptyProject('t')
  p = applyCommand(p, { action: 'add_media_clip', mediaId: 'a' }, ctx)
  return { ...p, captions: { language: 'en', provider: 'test', visible: true, style: defaultCaptionStyle(), cues, wordTiming: 'word' } }
}

describe('filler detection', () => {
  it('finds hesitation sounds but not real words', () => {
    const hits = detectFillers([cue('c1', 0, 'So um this is uh a free giveaway'), cue('c2', 10, 'ummmm that was hmm great')])
    expect(hits.map((h) => h.text)).toEqual(['um', 'uh', 'ummmm', 'hmm'])
    expect(hits.every((h) => !h.soft)).toBe(true)
  })
  it('soft fillers are opt-in and phrases are matched', () => {
    const c = [cue('c1', 0, 'it was like you know really good')]
    expect(detectFillers(c)).toHaveLength(0)
    const soft = detectFillers(c, { soft: true })
    expect(soft.map((h) => h.text)).toEqual(['like', 'you know'])
    expect(soft[1].from).toBe(3); expect(soft[1].to).toBe(4)
  })
  it('detects Sinhala hesitation sounds and custom words', () => {
    expect(detectFillers([cue('c', 0, 'මම අහ් ගියා')]).map((h) => h.text)).toEqual(['අහ්'])
    expect(detectFillers([cue('c', 0, 'right so basically yes')], { extra: ['basically'] }).map((h) => h.text)).toEqual(['basically'])
  })
  it('normWord strips punctuation but keeps Sinhala vowel signs', () => {
    expect(normWord('“Um,”')).toBe('um')
    expect(normWord('සුබ.')).toBe('සුබ')
  })
})

describe('word ranges', () => {
  it('absorbs at most pad seconds of the neighbouring silence', () => {
    const c = cue('c1', 0, 'a um b')           // a 0–.5, um .6–1.1, b 1.2–1.7
    const [r] = wordRanges([c], [{ cueId: 'c1', from: 1, to: 1 }], 0.08)
    expect(r.start).toBeCloseTo(0.6 - 0.05, 3) // gap is 0.1 → half = 0.05 (< pad)
    expect(r.end).toBeCloseTo(1.1 + 0.05, 3)
  })
})

describe('remove_fillers / delete_words', () => {
  const base = () => project([cue('c1', 0, 'So um this is uh a free giveaway')])
  it('ripples the filler words out of the video and the caption text', () => {
    const p = base()
    const before = projectDuration(p)
    const out = applyCommand(p, { action: 'remove_fillers' }, ctx)
    expect(out.captions!.cues[0].text).toBe('So this is a free giveaway')
    expect(out.captions!.cues[0].words!.map((w) => w.text)).toEqual(['So', 'this', 'is', 'a', 'free', 'giveaway'])
    // two 0.5 s words + their absorbed gaps (≈0.1 s each) were removed
    expect(before - projectDuration(out)).toBeGreaterThan(1.0)
    expect(before - projectDuration(out)).toBeLessThan(1.4)
    // remaining words are contiguous again and still ordered
    const w = out.captions!.cues[0].words!
    for (let i = 1; i < w.length; i++) expect(w[i].start).toBeGreaterThanOrEqual(w[i - 1].end - 1e-6)
  })
  it('keeps the audio from clicking: cut pieces get a short fade', () => {
    const out = applyCommand(base(), { action: 'remove_fillers' }, ctx)
    const pieces = out.clips.filter((c) => c.type === 'video')
    expect(pieces.length).toBe(3)
    expect(pieces[0].audio.fadeOut).toBeGreaterThan(0)
    expect(pieces[1].audio.fadeIn).toBeGreaterThan(0)
  })
  it('does nothing (and does not throw) when there are no fillers', () => {
    const p = project([cue('c1', 0, 'a perfectly clean sentence')])
    expect(applyCommand(p, { action: 'remove_fillers' }, ctx)).toBe(p)
  })
  it('needs captions', () => {
    expect(() => applyCommand(emptyProject('x'), { action: 'remove_fillers' }, ctx)).toThrow(/captions/i)
  })
  it('delete_words cuts exactly the chosen words and trims neighbours consistently', () => {
    const p = base()
    const out = applyCommand(p, { action: 'delete_words', words: [{ cue: 'c1', from: 6, to: 7 }] }, ctx) // "free giveaway"
    expect(out.captions!.cues[0].text).toBe('So um this is uh a')
    expect(projectDuration(out)).toBeLessThan(projectDuration(p) - 1.0)
  })
  it('delete_words across two cues merges ranges and removes empty cues', () => {
    const p = project([cue('c1', 0, 'one two'), cue('c2', 1.5, 'three four')])
    const out = applyCommand(p, { action: 'delete_words', words: [{ cue: 'c1', from: 0, to: 1 }, { cue: 'c2', from: 0, to: 0 }] }, ctx)
    expect(out.captions!.cues).toHaveLength(1)
    expect(out.captions!.cues[0].text).toBe('four')
    expect(out.captions!.cues[0].start).toBeLessThan(0.5)
  })
  it('rejects out-of-range word indexes', () => {
    expect(() => applyCommand(base(), { action: 'delete_words', words: [{ cue: 'c1', from: 0, to: 99 }] }, ctx)).toThrow(/words/)
    expect(() => applyCommand(base(), { action: 'delete_words', words: [{ cue: 'nope', from: 0, to: 0 }] }, ctx)).toThrow(/Unknown/)
  })
  it('validates through parseCommands and has a description', () => {
    const { commands, errors } = parseCommands([{ action: 'remove_fillers', soft: true }, { action: 'delete_words', words: [] }])
    expect(commands).toHaveLength(1); expect(errors).toHaveLength(1)
    expect(describeCommand(commands[0], base())).toMatch(/filler/i)
  })
})

describe('keywords', () => {
  it('prefers numbers, hype words and ALL-CAPS over filler vocabulary', () => {
    const q = cue('c', 0, 'You can win a FREE phone and 500 dollars')
    const picked = pickKeywords(q, { max: 3 }).map((i) => q.text.split(' ')[i])
    expect(picked).toContain('FREE'); expect(picked).toContain('500')
    expect(picked).not.toContain('You'); expect(picked).not.toContain('a')
  })
  it('returns nothing for a cue with no standout word', () => {
    expect(pickKeywords(cue('c', 0, 'and so it is'))).toEqual([])
  })
  it('highlight_keywords marks words, sets the colour, and clear removes them', () => {
    const p = project([cue('c1', 0, 'this is a secret giveaway'), cue('c2', 5, 'only 3 days left')])
    const out = applyCommand(p, { action: 'highlight_keywords', color: '#ff2d95' }, ctx)
    expect(out.captions!.style.keywordColor).toBe('#ff2d95')
    const flagged = out.captions!.cues.flatMap((q) => q.words!.filter((w) => w.key).map((w) => w.text))
    expect(flagged.length).toBe(2)
    expect(flagged).toContain('3')
    const cleared = applyCommand(out, { action: 'highlight_keywords', clear: true }, ctx)
    expect(cleared.captions!.cues.every((q) => q.words!.every((w) => !w.key))).toBe(true)
  })
  it('custom keywords always win', () => {
    const p = project([cue('c1', 0, 'visit our store today')])
    const out = applyCommand(p, { action: 'highlight_keywords', keywords: ['store'] }, ctx)
    expect(out.captions!.cues[0].words!.find((w) => w.key)?.text).toBe('store')
  })
  it('mark_word toggles a single word', () => {
    const p = project([cue('c1', 0, 'hello big world')])
    const on = applyCommand(p, { action: 'mark_word', cue: 'c1', index: 1, key: true }, ctx)
    expect(on.captions!.cues[0].words![1].key).toBe(true)
    const off = applyCommand(on, { action: 'mark_word', cue: 'c1', index: 1, key: false }, ctx)
    expect(off.captions!.cues[0].words![1].key).toBeUndefined()
  })
})

describe('emoji', () => {
  it('maps words to emoji (English plural tolerant, Sinhala exact)', () => {
    expect(suggestEmoji(cue('c', 0, 'this is on fire'))).toBe('🔥')
    expect(suggestEmoji(cue('c', 0, 'new gifts for you'))).toBe('🎁')
    expect(suggestEmoji(cue('c', 0, 'මුදල් ගැන කතා කරමු'))).toBe('💰')
    expect(suggestEmoji(cue('c', 0, 'nothing special here'))).toBeNull()
  })
  it('respects spacing between emoji and density', () => {
    const cues = ['fire', 'money', 'win', 'gift', 'love'].map((w, i) => cue(`c${i}`, i * 1.0, `big ${w}`))
    expect(planEmojis(cues, 1).size).toBeGreaterThanOrEqual(4) // every ~1 s
    expect(planEmojis(cues, 0.1).size).toBeLessThanOrEqual(1)  // ≥5.5 s apart
  })
  it('add_emojis / set_cue_emoji write cue.emoji and turn stickers on', () => {
    const p = project([cue('c1', 0, 'big fire'), cue('c2', 8, 'plain words')])
    const out = applyCommand(p, { action: 'add_emojis', density: 1 }, ctx)
    expect(out.captions!.cues[0].emoji).toBe('🔥'); expect(out.captions!.cues[1].emoji).toBeUndefined()
    const manual = applyCommand(out, { action: 'set_cue_emoji', cue: 'c2', emoji: '😂' }, ctx)
    expect(manual.captions!.cues[1].emoji).toBe('😂')
    expect(applyCommand(manual, { action: 'set_cue_emoji', cue: 'c2', emoji: null }, ctx).captions!.cues[1].emoji).toBeUndefined()
    expect(applyCommand(out, { action: 'add_emojis', clear: true, density: 0.1 }, ctx).captions!.cues.filter((q) => q.emoji).length).toBeLessThanOrEqual(1)
  })
  it('every emoji used has a bundled PNG', () => {
    for (const e of ['🔥', '💰', '🇱🇰', '❤️', '⚠️']) expect(existsSync(resolve(__dirname, '../assets/emoji', `${emojiFileName(e)}.png`)), e).toBe(true)
    expect(emojiFileName('❤️')).toBe('2764')
    expect(emojiFileName('🇱🇰')).toBe('1f1f1-1f1f0')
  })
})
