// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Transcript intelligence: filler-word detection, keyword picking and emoji suggestion.
 * Everything here is deterministic and offline (dictionaries + simple scoring) — no model calls — so results are
 * reproducible and explainable. Word *timing* comes from the caption cues; see CaptionTrack.wordTiming for how precise it is.
 */
import type { Cue, Word } from './types'
import { cueWords, graphemeLength, hasSinhala } from './captions'
import { EMOJI_WORDS } from './emoji'

/** Lower-cased word without surrounding punctuation (keeps letters, digits and combining marks such as Sinhala vowel signs). */
export const normWord = (w: string): string =>
  w.toLowerCase().normalize('NFC').replace(/[’‘`]/g, "'").replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, '')

// ───────────────────────── fillers ─────────────────────────
/** Sounds that are never part of a sentence: always safe to cut. */
const HARD_FILLERS = new Set([
  'um', 'umm', 'ummm', 'uhm', 'uhmm', 'uh', 'uhh', 'uhhh', 'er', 'err', 'erm', 'ah', 'ahh', 'ahhh', 'eh', 'ehh', 'hmm', 'hmmm', 'hm', 'mm', 'mmm', 'mhm', 'mmhmm', 'huh', 'aah', 'eee',
  // Sinhala hesitation sounds
  'අ', 'ආ', 'අහ්', 'ආහ්', 'එහ්', 'ම්ම්', 'හ්ම්', 'ඊ', 'අඃ',
])
/** Words that are often filler but can also be real speech — only cut when the user opts in. */
const SOFT_SINGLE = new Set(['like', 'basically', 'actually', 'literally', 'honestly', 'obviously', 'ඉතින්', 'ඉතිං', 'මේ', 'ඒ'])
const SOFT_PHRASES = [['you', 'know'], ['i', 'mean'], ['kind', 'of'], ['sort', 'of'], ['you', 'see']]

export interface WordHit {
  cueId: string
  /** word index range inside the cue (inclusive) */
  from: number; to: number
  text: string
  start: number; end: number
  /** true = “might be a real word” (opt-in) */
  soft: boolean
}

export function detectFillers(cues: Cue[], o: { soft?: boolean; extra?: string[] } = {}): WordHit[] {
  const extra = new Set((o.extra ?? []).map(normWord).filter(Boolean))
  const hits: WordHit[] = []
  for (const cue of cues) {
    const words = cueWords(cue)
    for (let i = 0; i < words.length; i++) {
      const n = normWord(words[i].text)
      if (!n) continue
      // repeated sound inside the word itself, e.g. "ummmm", "ahhhh"
      const stretched = /^(?:u+h*m+|u+h+|e+r+m*|a+h+|e+h+|h+m+|m{2,})$/.test(n)
      if (HARD_FILLERS.has(n) || stretched || extra.has(n)) { hits.push({ cueId: cue.id, from: i, to: i, text: words[i].text, start: words[i].start, end: words[i].end, soft: false }); continue }
      if (!o.soft) continue
      const phrase = SOFT_PHRASES.find((ph) => ph.every((w, k) => words[i + k] && normWord(words[i + k].text) === w))
      if (phrase) { const j = i + phrase.length - 1; hits.push({ cueId: cue.id, from: i, to: j, text: words.slice(i, j + 1).map((w) => w.text).join(' '), start: words[i].start, end: words[j].end, soft: true }); i = j; continue }
      if (SOFT_SINGLE.has(n)) hits.push({ cueId: cue.id, from: i, to: i, text: words[i].text, start: words[i].start, end: words[i].end, soft: true })
    }
  }
  return hits
}

/**
 * Timeline ranges to cut for a set of word spans. Each span grows into the silence on either side (by at most `pad` seconds,
 * never past the neighbouring words), so the cut removes the filler *and* the pause around it instead of leaving a double gap.
 */
export function wordRanges(cues: Cue[], spans: { cueId: string; from: number; to: number }[], pad = 0.08): { start: number; end: number }[] {
  const flat: { cueId: string; i: number; w: Word }[] = []
  for (const q of [...cues].sort((a, b) => a.start - b.start)) cueWords(q).forEach((w, i) => flat.push({ cueId: q.id, i, w }))
  const out: { start: number; end: number }[] = []
  for (const s of spans) {
    const a = flat.findIndex((f) => f.cueId === s.cueId && f.i === s.from)
    const b = flat.findIndex((f) => f.cueId === s.cueId && f.i === s.to)
    if (a < 0 || b < 0) continue
    const first = flat[a].w, last = flat[b].w
    const prevEnd = a > 0 ? flat[a - 1].w.end : first.start - pad
    const nextStart = b < flat.length - 1 ? flat[b + 1].w.start : last.end + pad
    const start = first.start - Math.max(0, Math.min(pad, (first.start - prevEnd) / 2))
    const end = last.end + Math.max(0, Math.min(pad, (nextStart - last.end) / 2))
    if (end - start > 0.02) out.push({ start, end })
  }
  return out
}

// ───────────────────────── keywords ─────────────────────────
const STOP = new Set((
  'a an the and or but if then so of to in on at by for with from as is are was were be been being am do does did done have has had having i me my mine we us our you your he him his she her it its they them their this that these those there here ' +
  'what which who whom whose when where why how not no yes can could will would shall should may might must just very really also too than about into over under up down out off again more most some any all each every other such only own same ' +
  'ok okay yeah well oh um uh er ah got get gets getting going gonna wanna let lets one two three said say says see saw look like know think thing things way lot much many dont doesnt didnt isnt arent wasnt cant wont im ive id ill youre youve youll thats theres'
).split(' '))
const STOP_SI = new Set(['සහ', 'හා', 'ඒ', 'මේ', 'එක', 'ඒක', 'මෙය', 'එය', 'ය', 'යි', 'ද', 'නම්', 'නමුත්', 'ඒත්', 'හරි', 'මම', 'අපි', 'ඔබ', 'ඔයා', 'ඔයාලා', 'එයා', 'ඔවුන්', 'තමයි', 'කියලා', 'කියල', 'වගේ', 'ගැන', 'සඳහා', 'විතරක්', 'තව', 'දැන්', 'ඉතින්', 'එහෙම', 'මෙහෙම', 'කරන', 'කරලා', 'වෙන', 'තියෙන', 'තිබෙන', 'නැහැ', 'නෑ', 'ඔව්', 'අනේ'])
const HYPE = new Set((
  'free new secret secrets best biggest huge stop never always now today win winner giveaway money million millions billion easy fast viral amazing insane crazy warning mistake mistakes truth hack hacks proven guaranteed limited exclusive bonus discount sale ' +
  'important must urgent finally breaking shocking incredible unbelievable powerful simple best worst impossible risk danger success rich fail failed failure growth profit income grow double triple only first last'
).split(' '))
const HYPE_SI = new Set(['නොමිලේ', 'අලුත්', 'රහස', 'රහස්', 'ලොකුම', 'වැදගත්', 'ලාභ', 'ජයග්‍රහණය', 'ජයග්‍රාහකයා', 'මුදල්', 'සල්ලි', 'ඉක්මනින්', 'අවවාදයයි', 'පරෙස්සම්', 'හොඳම', 'අමුතුම', 'පුදුමයි', 'වෙනස', 'තහනම්', 'විශේෂ', 'නිදහස'])

export interface KeywordOpts { max?: number; custom?: string[]; minScore?: number }

/** Scores the words of a cue by how “keyword-like” they are; higher = more worth highlighting. */
export function scoreWords(words: Word[], custom: string[] = []): number[] {
  const cu = new Set(custom.map(normWord).filter(Boolean))
  return words.map((w, i) => {
    const raw = w.text, n = normWord(raw)
    if (!n) return -99
    if (cu.has(n)) return 99
    const si = hasSinhala(n)
    if (si ? STOP_SI.has(n) : STOP.has(n)) return -10
    let s = 0
    if (/\d/.test(n) || /[$€£%]/.test(raw) || /^(?:rs\.?|lkr|usd)$/i.test(n)) s += 3
    if (!si && raw.length >= 3 && raw === raw.toUpperCase() && /[A-Z]/.test(raw)) s += 2.5
    if (si ? HYPE_SI.has(n) : HYPE.has(n)) s += 3
    if (/!+$/.test(raw)) s += 1.5
    if (/\?+$/.test(raw)) s += 0.5
    if (!si && i > 0 && /^[A-Z][a-z]/.test(raw) && !/[.!?]$/.test(words[i - 1].text)) s += 1.2
    s += Math.min(1.4, graphemeLength(n) * 0.14)
    if (i === words.length - 1) s += 0.3
    return s
  })
}

/** Indexes of the words to highlight in a cue (best first). Cues without anything worth highlighting return []. */
export function pickKeywords(cue: Cue, o: KeywordOpts = {}): number[] {
  const words = cueWords(cue)
  const scores = scoreWords(words, o.custom)
  const min = o.minScore ?? 2.0
  return scores.map((s, i) => ({ s, i })).filter((x) => x.s >= min).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, o.max ?? 1).map((x) => x.i).sort((a, b) => a - b)
}

// ───────────────────────── emoji ─────────────────────────
/** The emoji for a cue, or null. Words that are marked as keywords win; otherwise the first dictionary word in the cue. */
export function suggestEmoji(cue: Cue): string | null {
  const words = cueWords(cue)
  const order = [...words.keys()].sort((a, b) => Number(!!words[b].key) - Number(!!words[a].key) || a - b)
  for (const i of order) {
    const n = normWord(words[i].text)
    const e = EMOJI_WORDS[n]
    if (e) return e
    // simple plural / -ing / -ed tolerance for English
    if (!hasSinhala(n)) { const stem = n.replace(/(?:ing|ed|es|s)$/, ''); if (stem.length >= 3 && EMOJI_WORDS[stem]) return EMOJI_WORDS[stem] }
  }
  return null
}

/** Cue ids that should get an emoji at the requested density (0‥1), never closer together than `minGap` seconds. */
export function planEmojis(cues: Cue[], density = 0.5, minGap?: number): Map<string, string> {
  const gap = minGap ?? (6 - density * 5) // density 1 → 1 s, 0.5 → 3.5 s, 0.1 → 5.5 s
  const out = new Map<string, string>()
  let last = -Infinity
  for (const q of [...cues].sort((a, b) => a.start - b.start)) {
    if (q.start - last < gap) continue
    const e = suggestEmoji(q)
    if (!e) continue
    out.set(q.id, e); last = q.start
  }
  return out
}
