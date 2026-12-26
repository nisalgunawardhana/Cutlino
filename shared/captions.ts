// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { CaptionStyle, Cue, Word } from './types'
import { uid } from './types'

// ───────────────────────── text utils ─────────────────────────
export const SINHALA_RE = /[඀-෿]/
export const hasSinhala = (s: string) => SINHALA_RE.test(s)

let graphemeSeg: Intl.Segmenter | null = null
/** Number of user-perceived characters (Sinhala conjuncts / vowel signs count as one). */
export function graphemeLength(s: string): number {
  try {
    graphemeSeg ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    let n = 0
    for (const _ of graphemeSeg.segment(s)) n++
    return n
  } catch {
    return [...s].length
  }
}

/** Whitespace tokenisation. Sinhala separates words with spaces; ZWJ/ZWNJ stay inside tokens. */
export function tokenize(text: string): string[] {
  return text.replace(/\r/g, '').split(/[\s ]+/).filter(Boolean)
}

/** Words with timings: uses stored word timings if they match the text, else distributes by grapheme length. */
export function cueWords(cue: Cue): Word[] {
  const tokens = tokenize(cue.text)
  if (cue.words && cue.words.length === tokens.length && cue.words.every((w, i) => w.text === tokens[i])) return cue.words
  const total = Math.max(1, tokens.reduce((n, t) => n + graphemeLength(t), 0))
  const dur = Math.max(0.01, cue.end - cue.start)
  let t = cue.start
  return tokens.map((text) => {
    const d = (graphemeLength(text) / total) * dur
    const w = { text, start: t, end: t + d }
    t += d
    return w
  })
}

// ───────────────────────── pagination for display ─────────────────────────
export interface CaptionPage {
  start: number
  end: number
  lines: Word[][]
}

export function cuesToPages(cues: Cue[], style: Pick<CaptionStyle, 'maxWordsPerLine' | 'maxLines'>): CaptionPage[] {
  const pages: CaptionPage[] = []
  const perPage = Math.max(1, style.maxWordsPerLine * style.maxLines)
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    const words = cueWords(cue)
    if (!words.length) continue
    for (let i = 0; i < words.length; i += perPage) {
      const slice = words.slice(i, i + perPage)
      const lines: Word[][] = []
      // balance lines: spread words evenly over the needed number of lines
      const nLines = Math.min(style.maxLines, Math.ceil(slice.length / style.maxWordsPerLine))
      const per = Math.ceil(slice.length / nLines)
      for (let l = 0; l < slice.length; l += per) lines.push(slice.slice(l, l + per))
      const nextStart = i + perPage < words.length ? words[i + perPage].start : cue.end
      pages.push({ start: slice[0].start === words[0].start ? cue.start : slice[0].start, end: Math.max(slice[slice.length - 1].end, nextStart), lines })
    }
  }
  // avoid overlaps between pages
  for (let i = 0; i < pages.length - 1; i++) if (pages[i].end > pages[i + 1].start) pages[i].end = pages[i + 1].start
  return pages.filter((p) => p.end - p.start > 0.02)
}

// ───────────────────────── SRT / VTT ─────────────────────────
const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, '0')
function ts(s: number, sep: ',' | '.') {
  s = Math.max(0, s)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  const ms = Math.min(999, Math.round((s - Math.floor(s)) * 1000))
  return `${pad(h)}:${pad(m)}:${pad(sec)}${sep}${pad(ms, 3)}`
}

export function toSRT(cues: Cue[]): string {
  return [...cues].sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${c.text.trim()}\n`).join('\n')
}
export function toVTT(cues: Cue[]): string {
  return 'WEBVTT\n\n' + [...cues].sort((a, b) => a.start - b.start).map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.text.trim()}\n`).join('\n')
}

const parseTs = (s: string): number => {
  const m = s.trim().match(/(?:(\d+):)?(\d+):(\d+)[,.](\d+)/)
  if (!m) return NaN
  return (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000
}
export function parseSubtitles(src: string): Cue[] {
  const blocks = src.replace(/\r/g, '').replace(/^WEBVTT[^\n]*\n/, '').split(/\n{2,}/)
  const cues: Cue[] = []
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.length)
    const i = lines.findIndex((l) => l.includes('-->'))
    if (i < 0) continue
    const [a, z] = lines[i].split('-->')
    const start = parseTs(a), end = parseTs(z)
    if (!isFinite(start) || !isFinite(end)) continue
    cues.push({ id: uid('cue'), start, end, text: lines.slice(i + 1).join('\n') })
  }
  return cues
}

// ───────────────────────── cue editing helpers ─────────────────────────
export function splitCue(cue: Cue, at: number): [Cue, Cue] | null {
  if (at <= cue.start + 0.05 || at >= cue.end - 0.05) return null
  const words = cueWords(cue)
  const left = words.filter((w) => (w.start + w.end) / 2 < at)
  const right = words.filter((w) => (w.start + w.end) / 2 >= at)
  if (!left.length || !right.length) return null
  return [
    { id: cue.id, start: cue.start, end: at, text: left.map((w) => w.text).join(' '), words: left },
    { id: uid('cue'), start: at, end: cue.end, text: right.map((w) => w.text).join(' '), words: right },
  ]
}
export function mergeCues(a: Cue, b: Cue): Cue {
  const words = [...cueWords(a), ...cueWords(b)]
  return { id: a.id, start: a.start, end: b.end, text: `${a.text.trim()} ${b.text.trim()}`.trim(), words }
}

/** Moves or stretches a cue, keeping its word timings in the same proportions. */
export function retimeCue(cue: Cue, start: number, end: number): Cue {
  const k = (end - start) / Math.max(0.01, cue.end - cue.start)
  const at = (t: number) => start + (t - cue.start) * k
  return { ...cue, start, end, words: cue.words?.map((w) => ({ ...w, start: at(w.start), end: at(w.end) })) }
}

/** Break long raw cues (e.g. whole-paragraph segments) into subtitle-sized cues. */
export function normaliseCues(cues: Cue[], maxChars = 42, maxDur = 6): Cue[] {
  const out: Cue[] = []
  for (const cue of cues) {
    const words = cueWords(cue)
    let cur: Word[] = []
    const flush = () => {
      if (!cur.length) return
      out.push({ id: uid('cue'), start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(' '), words: cur })
      cur = []
    }
    for (const w of words) {
      const len = graphemeLength(cur.map((x) => x.text).join(' ') + ' ' + w.text)
      const dur = cur.length ? w.end - cur[0].start : 0
      if (cur.length && (len > maxChars || dur > maxDur || /[.!?।෴]$/.test(cur[cur.length - 1].text))) flush()
      cur.push(w)
    }
    flush()
  }
  // ensure minimal sanity: monotonically increasing, min duration
  out.sort((a, b) => a.start - b.start)
  for (let i = 0; i < out.length; i++) {
    if (out[i].end - out[i].start < 0.2) out[i].end = out[i].start + 0.2
    if (i < out.length - 1 && out[i].end > out[i + 1].start) out[i].end = Math.max(out[i].start + 0.05, out[i + 1].start)
  }
  return out
}

export const LANGUAGES = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'en', label: 'English' },
  { code: 'si', label: 'Sinhala (සිංහල)' },
  { code: 'mixed', label: 'Mixed Sinhala + English' },
]

// ───────────────────────── emoji sticker placement ─────────────────────────
export interface EmojiPlacement { emoji: string; start: number; end: number; /** centre x, top y and edge length in output pixels */ cx: number; top: number; size: number }
/** Longest a sticker stays on screen even if its caption lasts longer. */
export const EMOJI_MAX_SECONDS = 2.4

/**
 * Where an emoji sticker sits: centred above the caption block (the block's bottom edge is `positionY`, each line is
 * `size × lineSpacing` tall). Used by BOTH the live preview and the FFmpeg export so they always agree.
 */
export function emojiPlacements(cues: Cue[], st: CaptionStyle, W: number, H: number): EmojiPlacement[] {
  if (st.showEmoji === false) return []
  const sc = Math.min(W, H) / 1080
  const out: EmojiPlacement[] = []
  for (const q of cues) {
    if (!q.emoji) continue
    const lines = Math.max(1, ...cuesToPages([q], st).map((p) => p.lines.length))
    const blockH = lines * st.size * sc * st.lineSpacing
    const size = st.size * sc * (st.emojiScale ?? 1.6)
    const top = st.positionY * H - blockH - size * 1.05
    out.push({ emoji: q.emoji, start: q.start, end: Math.min(q.end, q.start + EMOJI_MAX_SECONDS), cx: W / 2 + (st.positionX ?? 0) * W, top: Math.max(0, top), size })
  }
  return out
}
