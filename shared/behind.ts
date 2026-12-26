// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * "Behind me": an item sits between the main video and a cut-out copy of the person in it.
 * Draw order: main video → behind items → the person again → everything else.
 * The preview and the export both take their layers from here.
 */
import { mainTrackId } from './magnet'
import { shiftKeys } from './effects'
import type { Clip, Cutout, Project } from './types'

/** extra source seconds cut out on each side, so nudging an item does not need a new cut-out */
export const SUBJECT_PAD = 2

export const isBehind = (p: Project, c: Clip) =>
  !!c.behind && (c.type === 'text' || c.type === 'image' || c.type === 'video')
  && c.trackId !== mainTrackId(p) && !p.tracks.find((t) => t.id === c.trackId)?.hidden

export const captionsBehind = (p: Project) => !!(p.captions?.visible && p.captions.style.behind && p.captions.cues.length)

interface Span { start: number; end: number; outline: number; color: string }
/** Short pauses between captions are bridged, so the person is not cut in and out for every sentence. */
const CAPTION_GAP = 1.5

/** Every stretch of the timeline that has something behind the person, in time order. */
function behindSpans(p: Project): Span[] {
  const spans: Span[] = p.clips.filter((c) => isBehind(p, c)).map((c) => ({ start: c.start, end: c.start + c.duration, ...c.behind! }))
  if (captionsBehind(p)) {
    let cur: Span | null = null
    for (const q of [...p.captions!.cues].sort((a, b) => a.start - b.start)) {
      if (cur && q.start - cur.end <= CAPTION_GAP) cur.end = Math.max(cur.end, q.end)
      else spans.push((cur = { start: q.start, end: q.end, ...p.captions!.style.behind! }))
    }
  }
  return spans.sort((a, b) => a.start - b.start)
}

export interface SubjectWindow { clip: Clip; start: number; end: number; outline: number; color: string }

/** Timeline stretches where the person has to be drawn again, per main-track clip. */
export function subjectWindows(p: Project): SubjectWindow[] {
  const items = behindSpans(p)
  if (!items.length) return []
  const main = mainTrackId(p)
  const out: SubjectWindow[] = []
  for (const m of p.clips.filter((c) => c.trackId === main && c.type === 'video' && c.mediaId).sort((a, b) => a.start - b.start)) {
    let cur: SubjectWindow | null = null
    for (const b of items) {
      const start = Math.max(m.start, b.start), end = Math.min(m.start + m.duration, b.end)
      if (end - start < 0.04) continue
      const { outline, color } = b
      if (cur && start <= cur.end + 0.001) {
        cur.end = Math.max(cur.end, end)
        if (outline > cur.outline) { cur.outline = outline; cur.color = color }
      } else out.push((cur = { clip: m, start, end, outline, color }))
    }
  }
  return out
}

const sourceRange = (w: SubjectWindow) => {
  const from = w.clip.in + (w.start - w.clip.start) * w.clip.speed
  return { from, to: from + (w.end - w.start) * w.clip.speed }
}
const covers = (m: Cutout | null | undefined, from: number, to: number) => !!m && from >= m.from - 0.05 && to <= m.to + 0.05

/** The part of the main clip that is drawn again, showing only the person. Null until it has been cut out. */
export function subjectSlice(w: SubjectWindow, i: number): Clip | null {
  const m = w.clip
  const { from, to } = sourceRange(w)
  const matte = covers(m.subject, from, to) ? m.subject! : covers(m.cutout, from, to) ? m.cutout! : null
  if (!matte) return null
  const offset = from - m.in
  return {
    ...shiftKeys(m, w.start - m.start), backdrop: null, id: `${m.id}~subject${i}`, start: w.start, duration: w.end - w.start, in: from, cutout: matte, frame: null,
    audio: { ...m.audio, muted: true },
    transitionIn: Math.abs(w.start - m.start) < 0.01 ? m.transitionIn : null,
    transitionOut: Math.abs(w.end - m.start - m.duration) < 0.01 ? m.transitionOut : null,
    reframe: m.reframe && { ...m.reframe, keyframes: m.reframe.keyframes.map((k) => ({ ...k, t: k.t - offset })) },
  }
}

export interface SubjectNeed { clipId: string; from: number; to: number }

/** What still has to be cut out. One range per clip, wide enough to keep what that clip already has. */
export function missingSubjects(p: Project): SubjectNeed[] {
  const need = new Map<string, SubjectNeed>()
  subjectWindows(p).forEach((w, i) => {
    if (subjectSlice(w, i)) return
    const { from, to } = sourceRange(w)
    const m = w.clip
    const lo = Math.max(m.in, from - SUBJECT_PAD), hi = Math.min(m.in + m.duration * m.speed, to + SUBJECT_PAD)
    const cur = need.get(m.id)
    need.set(m.id, {
      clipId: m.id,
      from: Math.min(lo, cur?.from ?? lo, m.subject?.from ?? lo),
      to: Math.max(hi, cur?.to ?? hi, m.subject?.to ?? hi),
    })
  })
  return [...need.values()]
}

export interface Subject { clip: Clip; outline: number; color: string }

/** Splits pictures (already in track order) around the person. With nothing behind, `under` is simply all of them. */
export function behindLayers(p: Project, visual: Clip[]): { under: Clip[]; behind: Clip[]; subjects: Subject[]; over: Clip[] } {
  if (!captionsBehind(p) && !p.clips.some((c) => isBehind(p, c))) return { under: visual, behind: [], subjects: [], over: [] }
  const order = new Map(p.tracks.map((t, i) => [t.id, i]))
  const mainAt = order.get(mainTrackId(p)!) ?? 0
  const rest = visual.filter((c) => !isBehind(p, c))
  const subjects = subjectWindows(p).flatMap((w, i) => {
    const clip = subjectSlice(w, i)
    return clip && !p.tracks.find((t) => t.id === clip.trackId)?.hidden ? [{ clip, outline: w.outline, color: w.color }] : []
  })
  return {
    under: rest.filter((c) => order.get(c.trackId)! <= mainAt),
    behind: visual.filter((c) => isBehind(p, c)),
    subjects,
    over: rest.filter((c) => order.get(c.trackId)! > mainAt),
  }
}
