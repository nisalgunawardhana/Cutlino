// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Speech-to-text with a provider abstraction.
 *
 *   gemini         — best Sinhala + mixed Sinhala/English text accuracy; PHRASE-level timestamps only
 *   openai-whisper — word-level timestamps (strong English; weaker Sinhala)
 *   whisper-cpp    — fully local, no API key (needs a whisper.cpp build + model)
 *
 * Providers return segments; the orchestrator extracts audio per clip, chunks it, maps source
 * time → timeline time (trim + speed aware), snaps coarse timings to real speech onsets/offsets
 * using FFmpeg silence detection, and normalises into subtitle-sized cues.
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { Type } from '@google/genai'
import { nanoid } from 'nanoid'
import { normaliseCues } from '../../shared/captions'
import type { Clip, Cue, Project } from '../../shared/types'
import { uid } from '../../shared/types'
import { env, LIMITS, TMP_DIR } from '../config'
import { FFMPEG, run } from '../ffmpeg'
import { HttpError, media as mediaStore } from '../store'
import { geminiJSON } from './gemini'

export interface Segment { start: number; end: number; text: string; words?: { text: string; start: number; end: number }[] }
export interface ProviderResult { language: string; segments: Segment[] }
export interface TranscribeOpts { language: string; signal?: AbortSignal; durationSec: number; /** keep hesitation sounds (um, uh…) instead of cleaning them up */ verbatim?: boolean }
export interface Provider {
  id: string; label: string; note: string
  timing: 'word' | 'phrase'
  available(): boolean
  transcribe(file: string, o: TranscribeOpts): Promise<ProviderResult>
}

// ───────────────────────── providers ─────────────────────────
const LANG_NAME: Record<string, string> = { en: 'English', si: 'Sinhala (සිංහල)', mixed: 'a mix of Sinhala and English' }

const gemini: Provider = {
  id: 'gemini', label: 'Google Gemini', timing: 'phrase',
  note: 'Best for Sinhala and mixed Sinhala/English. Timestamps are phrase-level and are snapped to detected speech boundaries.',
  available: () => !!env.geminiKey(),
  async transcribe(file, o) {
    const lang = o.language === 'auto' ? 'the language actually spoken (English, Sinhala, or a mix of both)' : LANG_NAME[o.language] ?? o.language
    const prompt = `Transcribe the speech in this audio clip (${o.durationSec.toFixed(1)} seconds long). The speech is ${lang}.

Rules:
- Output subtitle segments of at most ~8 words each, in spoken order, each with start and end times in SECONDS from the beginning of this clip (decimals, e.g. 12.48). Times must be monotonically increasing, within 0–${o.durationSec.toFixed(1)}, and match when the words are actually spoken.
- Write Sinhala speech in Sinhala script (සිංහල) exactly as spoken. NEVER translate Sinhala into English and NEVER transliterate Sinhala into Latin letters.
- Write English words/sentences in English (Latin script). In mixed speech keep each word in the language it was spoken in.
- Use natural punctuation. Do not add words that were not spoken. Skip music, silence and non-speech. If there is no speech return an empty list.${o.verbatim ? `
- VERBATIM MODE: write down EVERY hesitation / filler sound exactly as spoken ("um", "uh", "ah", "er", "hmm", Sinhala "අහ්", "ආ"), false starts and repeated words. Never clean the speech up or drop fillers.` : ''}
- Set "language" to "en", "si" or "mixed" for the dominant spoken language.`
    const audio = readFileSync(file)
    const out = await geminiJSON<{ language: string; segments: { start: number; end: number; text: string }[] }>({
      prompt, parts: [{ mimeType: 'audio/mp3', data: audio }], temperature: 0, signal: o.signal,
      schema: { type: Type.OBJECT, properties: { language: { type: Type.STRING }, segments: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { start: { type: Type.NUMBER }, end: { type: Type.NUMBER }, text: { type: Type.STRING } }, required: ['start', 'end', 'text'] } } }, required: ['language', 'segments'] },
    })
    const segs = (out.segments ?? []).filter((s) => s.text?.trim() && isFinite(s.start) && isFinite(s.end))
      .map((s) => ({ start: Math.max(0, s.start), end: Math.min(o.durationSec, Math.max(s.end, s.start + 0.2)), text: s.text.trim() }))
    return { language: out.language ?? o.language, segments: segs }
  },
}

const whisperApi: Provider = {
  id: 'openai-whisper', label: 'OpenAI Whisper API', timing: 'word',
  note: 'Word-level timestamps. Excellent English; Sinhala accuracy is noticeably lower than Gemini.',
  available: () => !!env.openaiKey(),
  async transcribe(file, o) {
    const form = new FormData()
    form.append('file', new Blob([readFileSync(file)], { type: 'audio/mpeg' }), 'audio.mp3')
    form.append('model', env.whisperModel())
    form.append('response_format', 'verbose_json')
    form.append('timestamp_granularities[]', 'word')
    form.append('timestamp_granularities[]', 'segment')
    if (o.language === 'en' || o.language === 'si') form.append('language', o.language)
    // a disfluent example prompt nudges Whisper to keep fillers instead of silently dropping them
    if (o.verbatim) form.append('prompt', 'Umm, let me think, like, hmm... Okay, uh, so, you know, here is what I, I mean, am saying.')
    const res = await fetch(`${env.openaiBase()}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${env.openaiKey()}` }, body: form, signal: o.signal })
    if (!res.ok) throw new HttpError(502, `Whisper API error ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const j = (await res.json()) as { language?: string; segments?: { start: number; end: number; text: string }[]; words?: { word: string; start: number; end: number }[] }
    const words = j.words ?? []
    const segments: Segment[] = (j.segments ?? []).map((s) => ({
      start: s.start, end: s.end, text: s.text.trim(),
      words: words.filter((w) => w.start >= s.start - 0.01 && w.end <= s.end + 0.05).map((w) => ({ text: w.word.trim(), start: w.start, end: w.end })),
    }))
    return { language: j.language === 'sinhala' ? 'si' : j.language === 'english' ? 'en' : j.language ?? o.language, segments }
  },
}

/** whisper.cpp run with `--max-len 1 --split-on-word` returns one entry per word; this regroups them into phrases (by pause and punctuation). */
export function groupWhisperWords(entries: { from: number; to: number; text: string }[], maxGap = 0.6, maxWords = 9): Segment[] {
  const segs: Segment[] = []
  let cur: { text: string; start: number; end: number }[] = []
  const flush = () => {
    if (!cur.length) return
    segs.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(' '), words: cur })
    cur = []
  }
  for (const e of entries) {
    const text = e.text.trim()
    if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) continue // [MUSIC], (laughs) …
    const w = { text, start: e.from / 1000, end: Math.max(e.to, e.from + 20) / 1000 }
    // sub-word pieces (no leading space in the raw token) glue onto the previous word
    if (cur.length && !/^\s/.test(e.text) && !/[.!?,]$/.test(cur[cur.length - 1].text)) { const last = cur[cur.length - 1]; last.text += text; last.end = w.end; continue }
    if (cur.length && (w.start - cur[cur.length - 1].end > maxGap || cur.length >= maxWords || /[.!?।]$/.test(cur[cur.length - 1].text))) flush()
    cur.push(w)
  }
  flush()
  return segs
}

const whisperCpp: Provider = {
  id: 'whisper-cpp', label: 'whisper.cpp (local)', timing: 'word',
  note: 'Runs offline with word-level timestamps. Set WHISPER_CPP_BIN and WHISPER_CPP_MODEL (a multilingual ggml model such as large-v3).',
  available: () => !!(env.whisperCppBin() && env.whisperCppModel()),
  async transcribe(file, o) {
    const dir = resolve(TMP_DIR, `wh_${nanoid(6)}`)
    mkdirSync(dir, { recursive: true })
    try {
      const wav = resolve(dir, 'a.wav')
      await run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-ar', '16000', '-ac', '1', wav], { signal: o.signal })
      const lang = o.language === 'en' || o.language === 'si' ? o.language : 'auto'
      const args = ['-m', env.whisperCppModel(), '-f', wav, '-l', lang, '-ml', '1', '-sow', '-oj', '-of', resolve(dir, 'out')]
      if (o.verbatim) args.push('--prompt', 'Umm, let me think, like, hmm... Okay, uh, so, you know, here is what I, I mean, am saying.')
      const r = await run(env.whisperCppBin(), args, { signal: o.signal })
      if (r.code !== 0) throw new HttpError(502, `whisper.cpp failed: ${r.stderr.slice(-200)}`)
      const j = JSON.parse(readFileSync(resolve(dir, 'out.json'), 'utf8')) as { result?: { language?: string }; transcription?: { offsets: { from: number; to: number }; text: string }[] }
      return { language: j.result?.language ?? o.language, segments: groupWhisperWords((j.transcription ?? []).map((s) => ({ from: s.offsets.from, to: s.offsets.to, text: s.text }))) }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  },
}

export const PROVIDERS: Provider[] = [gemini, whisperApi, whisperCpp]
export const getProvider = (id: string) => {
  const p = PROVIDERS.find((x) => x.id === id) ?? (id === 'auto' ? PROVIDERS.find((x) => x.available()) : undefined)
  if (!p) throw new HttpError(400, `Unknown transcription provider "${id}"`)
  if (!p.available()) throw new HttpError(503, `${p.label} is not configured. ${p.note}`)
  return p
}

// ───────────────────────── audio helpers ─────────────────────────
const CHUNK = 240 // seconds per provider request

async function extractAudio(src: string, from: number, span: number, out: string, signal?: AbortSignal) {
  const r = await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(from), '-t', String(span), '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '48k', out], { signal })
  if (r.code !== 0) throw new Error(`Audio extraction failed: ${r.stderr.slice(-200)}`)
}

/** Speech intervals (seconds from start of file) from FFmpeg silencedetect. */
export async function speechIntervals(file: string, duration: number, signal?: AbortSignal, noiseDb = -32, minSilence = 0.18): Promise<{ start: number; end: number }[]> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-i', file, '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilence}`, '-f', 'null', '-'], { signal })
  const sil: { start: number; end: number }[] = []
  let cur: number | null = null
  for (const line of r.stderr.split('\n')) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/), e = line.match(/silence_end:\s*([\d.]+)/)
    if (s) cur = Math.max(0, parseFloat(s[1]))
    if (e && cur !== null) { sil.push({ start: cur, end: parseFloat(e[1]) }); cur = null }
  }
  if (cur !== null) sil.push({ start: cur, end: duration })
  const speech: { start: number; end: number }[] = []
  let t = 0
  for (const s of sil) { if (s.start > t + 0.02) speech.push({ start: t, end: s.start }); t = s.end }
  if (t < duration - 0.02) speech.push({ start: t, end: duration })
  return speech
}

function snapToSpeech(segs: Segment[], speech: { start: number; end: number }[], maxShift = 0.9): Segment[] {
  if (!speech.length) return segs
  const nearest = (t: number, key: 'start' | 'end') => {
    let best: number | null = null, bd = maxShift
    for (const s of speech) { const d = Math.abs(s[key] - t); if (d < bd) { bd = d; best = s[key] } }
    return best
  }
  return segs.map((s) => {
    const ns = nearest(s.start, 'start'), ne = nearest(s.end, 'end')
    const start = ns ?? s.start
    let end = ne ?? s.end
    if (end <= start + 0.15) end = s.end > start + 0.15 ? s.end : start + 0.3
    return { ...s, start, end }
  })
}

// ───────────────────────── orchestrator ─────────────────────────
export interface TranscribeJobOpts {
  project: Project; clipIds?: string[]; language: string; provider: string
  range?: { start: number; end: number }
  verbatim?: boolean
  signal: AbortSignal; progress: (p: number, msg?: string) => void
}

export async function transcribeProject(o: TranscribeJobOpts): Promise<{ language: string; provider: string; timing: 'word' | 'phrase'; cues: Cue[]; note?: string }> {
  const provider = getProvider(o.provider)
  const clips = o.project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && c.mediaId && !c.audio.muted
    && !(o.project.tracks.find((t) => t.id === c.trackId)?.muted)
    && (o.clipIds?.length ? o.clipIds.includes(c.id) : c.audio.role !== 'music'))
    .filter((c) => !o.range || (c.start < o.range.end && c.start + c.duration > o.range.start))
    .sort((a, b) => a.start - b.start)
  // clips sharing media+source range (video + detached audio) would be transcribed twice
  const seen = new Set<string>()
  const todo = clips.filter((c) => { const k = `${c.mediaId}:${c.in.toFixed(2)}:${c.start.toFixed(2)}`; if (seen.has(k)) return false; seen.add(k); return true })
  if (!todo.length) throw new HttpError(400, 'No audible clips to transcribe. Select a clip with speech.')
  const totalSec = todo.reduce((s, c) => s + c.duration * c.speed, 0)
  if (totalSec > LIMITS.maxTranscribeSeconds) throw new HttpError(400, `Too much audio (${Math.round(totalSec)}s). Limit is ${LIMITS.maxTranscribeSeconds}s per request.`)

  const work = resolve(TMP_DIR, `tr_${nanoid(6)}`)
  mkdirSync(work, { recursive: true })
  const cues: Cue[] = []
  const langVotes: Record<string, number> = {}
  let doneSec = 0
  try {
    for (const c of todo) {
      const m = mediaStore.get(c.mediaId!)
      if (!m || !m.hasAudio) continue
      const src = mediaStore.originalPath(m)
      // limit the source window to the requested range
      let srcFrom = c.in, srcSpan = c.duration * c.speed
      if (o.range) {
        const a = Math.max(c.start, o.range.start), b = Math.min(c.start + c.duration, o.range.end)
        srcFrom = c.in + (a - c.start) * c.speed; srcSpan = (b - a) * c.speed
      }
      const tl = (srcT: number) => c.start + (srcFrom - c.in) / c.speed + srcT / c.speed // source-window time → timeline time
      for (let off = 0; off < srcSpan - 0.05; off += CHUNK) {
        if (o.signal.aborted) throw new Error('cancelled')
        const span = Math.min(CHUNK, srcSpan - off)
        const file = resolve(work, `${c.id}_${off}.mp3`)
        o.progress(0.05 + 0.85 * (doneSec / totalSec), `Extracting audio · ${c.name}`)
        await extractAudio(src, srcFrom + off, span, file, o.signal)
        o.progress(0.05 + 0.85 * ((doneSec + span * 0.3) / totalSec), `Transcribing with ${provider.label}…`)
        const res = await provider.transcribe(file, { language: o.language, signal: o.signal, durationSec: span, verbatim: o.verbatim })
        langVotes[res.language] = (langVotes[res.language] ?? 0) + span
        let segs = res.segments
        if (provider.timing === 'phrase') segs = snapToSpeech(segs, await speechIntervals(file, span, o.signal))
        for (const s of segs) {
          const start = tl(off + s.start), end = tl(off + s.end)
          cues.push({
            id: uid('cue'), start, end, text: s.text,
            words: s.words?.length ? s.words.map((w) => ({ text: w.text, start: tl(off + w.start), end: tl(off + w.end) })) : undefined,
          })
        }
        doneSec += span
      }
    }
  } finally { rmSync(work, { recursive: true, force: true }) }
  if (!cues.length) throw new HttpError(422, 'No speech was detected in the selected audio.')
  const language = Object.entries(langVotes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? o.language
  // tidy: sort, split long segments, enforce min duration / no overlap
  const out = normaliseCues(cues.sort((a, b) => a.start - b.start))
  return { language, provider: provider.id, timing: provider.timing, cues: out, note: provider.timing === 'phrase' ? 'Timing is phrase-level (snapped to speech boundaries); words are spread evenly within each phrase.' : undefined }
}

export type { Clip }
