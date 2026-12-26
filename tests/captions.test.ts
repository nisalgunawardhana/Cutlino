// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { cueWords, cuesToPages, graphemeLength, hasSinhala, mergeCues, normaliseCues, parseSubtitles, splitCue, toSRT, toVTT } from '../shared/captions'
import { buildAss } from '../server/render/ass'
import { CAPTION_PRESETS } from '../shared/presets'
import { retimeCue } from '../shared/captions'
import { emptyProject } from '../shared/types'

const SI = 'ආයුබෝවන් මම ඔබට සුබ පැතුම් එවනවා'

describe('captions', () => {
  it('detects and keeps Sinhala intact (no transliteration)', () => {
    expect(hasSinhala(SI)).toBe(true)
    expect(cueWords({ id: '1', start: 0, end: 3, text: SI }).map((w) => w.text).join(' ')).toBe(SI)
  })
  it('counts grapheme clusters for Sinhala conjuncts', () => {
    expect(graphemeLength('ශ්‍රී')).toBeLessThan([...'ශ්‍රී'].length)
  })
  it('distributes time across words proportionally and contiguously', () => {
    const w = cueWords({ id: '1', start: 1, end: 4, text: 'one three fifteen' })
    expect(w[0].start).toBe(1); expect(w[2].end).toBeCloseTo(4)
    w.slice(1).forEach((x, i) => expect(x.start).toBeCloseTo(w[i].end))
  })
  it('SRT / VTT round-trip', () => {
    const cues = [{ id: 'a', start: 0.5, end: 2.25, text: SI }, { id: 'b', start: 3, end: 4, text: 'Hello\nworld' }]
    const back = parseSubtitles(toSRT(cues))
    expect(back.map((c) => [c.start, c.end, c.text])).toEqual(cues.map((c) => [c.start, c.end, c.text]))
    expect(toVTT(cues)).toMatch(/^WEBVTT/)
    expect(parseSubtitles(toVTT(cues))).toHaveLength(2)
  })
  it('splits and merges cues without losing words', () => {
    const q = { id: 'x', start: 0, end: 4, text: 'a b c d' }
    const [l, r] = splitCue(q, 2)!
    expect(l.text).toBe('a b'); expect(r.text).toBe('c d')
    expect(mergeCues(l, r).text).toBe('a b c d')
  })
  it('normalises long segments into subtitle-sized cues', () => {
    const long = { id: 'l', start: 0, end: 20, text: Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ') }
    const out = normaliseCues([long])
    expect(out.length).toBeGreaterThan(3)
    out.forEach((c) => { expect(c.end).toBeGreaterThan(c.start) })
  })
  it('paginates by words per line / max lines', () => {
    const pages = cuesToPages([{ id: '1', start: 0, end: 6, text: 'a b c d e f g h i j' }], { maxWordsPerLine: 3, maxLines: 2 })
    expect(pages.length).toBe(2); expect(pages[0].lines).toHaveLength(2)
  })
})

describe('ASS burn-in', () => {
  it('emits Sinhala text with a Sinhala-capable font and word timing', () => {
    const p = emptyProject('t', { width: 1080, height: 1920 })
    p.captions = { language: 'si', provider: null, visible: true, style: { ...CAPTION_PRESETS.find((x) => x.id === 'tiktok')!.style }, cues: [{ id: '1', start: 0, end: 3, text: `${SI} hello` }] }
    const ass = buildAss(p, { width: 1080, height: 1920, burnCaptions: true })!
    expect(ass).toContain('PlayResX: 1080'); expect(ass).toContain('Noto Sans Sinhala'); expect(ass).toContain(SI.split(' ')[0])
    expect(ass.match(/Dialogue:/g)!.length).toBeGreaterThan(0)
  })
  it('returns null when there is nothing to draw', () => {
    expect(buildAss(emptyProject('t'), { width: 1920, height: 1080, burnCaptions: true })).toBeNull()
  })
})

describe('retiming a cue', () => {
  it('scales word timings with the cue', () => {
    const cue = retimeCue({ id: 'c', start: 2, end: 4, text: 'a b', words: [{ text: 'a', start: 2, end: 3 }, { text: 'b', start: 3, end: 4 }] }, 10, 14)
    expect(cue.words!.map((w) => [w.start, w.end])).toEqual([[10, 12], [12, 14]])
  })
})
