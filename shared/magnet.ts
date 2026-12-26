// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Magnetic main track: its clips always touch and the first one starts at 00:00.
 * Whatever is tied to the picture (captions, text, overlays, voice) moves along with it; music stays where it is.
 */
import type { Clip, Cue, Project, Word } from './types'
import { clipEnd, clipsOnTrack, EPS } from './timeline'

export function mainTrackId(p: Pick<Project, 'tracks'>): string | undefined {
  return (p.tracks.find((t) => t.id === 'v1' && t.kind === 'video') ?? p.tracks.find((t) => t.kind === 'video'))?.id
}

const follows = (p: Project, c: Clip, main: string) =>
  c.trackId !== main && !(c.type === 'audio' && c.audio.role === 'music') && !p.tracks.find((t) => t.id === c.trackId)?.locked

/** The main-track clips, or null when the magnet has nothing to do (locked, or only backgrounds there). */
function mainClips(p: Project): { main: string; clips: Clip[] } | null {
  const main = mainTrackId(p)
  if (!main || p.tracks.find((t) => t.id === main)!.locked) return null
  const clips = clipsOnTrack(p, main)
  return clips.some((c) => c.type === 'video' || c.type === 'image') ? { main, clips } : null
}

/**
 * Closes every gap (and overlap) on the main track. `prev` is the project before the edit: a trimmed clip keeps the
 * place it had there, even when its new edge reaches past a neighbour.
 */
export function magnetize(p: Project, prev?: Project): Project {
  const found = mainClips(p)
  if (!found) return p
  const { main } = found
  const order = (c: Clip) => {
    const old = prev?.clips.find((x) => x.id === c.id)
    const trimmed = old && old.trackId === c.trackId && (Math.abs(old.start - c.start) < EPS || Math.abs(clipEnd(old) - clipEnd(c)) < EPS)
    return trimmed ? old.start : c.start
  }
  let cursor = 0
  const spans = [...found.clips].sort((a, b) => order(a) - order(b)).map((c) => {
    const span = { id: c.id, start: c.start, end: clipEnd(c), to: cursor, toEnd: cursor + c.duration }
    cursor = span.toEnd
    return span
  })
  if (spans.every((s) => Math.abs(s.to - s.start) < EPS)) return p

  /** where a moment of the old timeline ends up; moments inside a closed gap collapse onto the cut */
  const at = (t: number) => {
    let s: (typeof spans)[number] | undefined
    for (const x of spans) if (x.start <= t + EPS) s = x
    if (!s) return Math.max(0, Math.min(t, spans[0].to))
    if (t < s.end - EPS || s === spans[spans.length - 1]) return t + (t < s.end - EPS ? s.to - s.start : s.toEnd - s.end)
    return s.toEnd
  }
  const to = new Map(spans.map((s) => [s.id, s.to]))
  const clips = p.clips.map((c) => {
    const start = to.get(c.id) ?? (follows(p, c, main) ? Math.max(0, at(c.start)) : c.start)
    return start === c.start ? c : { ...c, start }
  })

  const retimed = (captions: NonNullable<Project['captions']>) => {
    const spoken = p.clips.filter((c) => c.trackId !== main && (c.type === 'video' || (c.type === 'audio' && c.audio.role === 'voice')))
    const cues: Cue[] = []
    for (const q of captions.cues) {
      const start = at(q.start), end = at(q.end)
      if (end - start < 0.05) {
        // its footage was removed — unless something off the main track is still saying it
        if (spoken.some((c) => q.start < clipEnd(c) && q.end > c.start)) cues.push(shiftCue(q, start - q.start))
        continue
      }
      const words = q.words?.map((w): Word => ({ ...w, start: at(w.start), end: at(w.end) }))
      const kept = words?.filter((w) => w.end - w.start > 0.005)
      if (!words || kept!.length === words.length) cues.push({ ...q, start, end, words })
      else if (kept!.length) cues.push({ ...q, start, end, words: kept, text: kept!.map((w) => w.text).join(' ') })
    }
    return { ...captions, cues }
  }
  return { ...p, clips, captions: p.captions && retimed(p.captions), ...(p.extraCaptions ? { extraCaptions: p.extraCaptions.map(retimed) } : {}) }
}

const shiftCue = (q: Cue, d: number): Cue => ({ ...q, start: q.start + d, end: q.end + d, words: q.words?.map((w) => ({ ...w, start: w.start + d, end: w.end + d })) })

/** Position (0 = first) clips dropped at time `t` take among the other main-track clips. */
export function insertIndex(p: Project, clipIds: string | string[], t: number): number {
  const main = mainTrackId(p)
  return main ? clipsOnTrack(p, main, [clipIds].flat()).filter((c) => c.start + c.duration / 2 < t).length : 0
}

/** Puts clips, as one block in time order, at `index` on the main track and packs it; captions and overlays travel with the clip they sit on. */
export function placeOnMain(p: Project, clipIds: string | string[], index: number): Project {
  const main = mainTrackId(p)
  const ids = new Set([clipIds].flat())
  const moving = p.clips.filter((c) => ids.has(c.id)).sort((a, b) => a.start - b.start)
  if (!main || !moving.length) return p
  const old = clipsOnTrack(p, main)
  const next = old.filter((c) => !ids.has(c.id))
  next.splice(index, 0, ...moving)
  const to = new Map<string, number>()
  let cursor = 0
  for (const c of next) { to.set(c.id, cursor); cursor += c.duration }
  const delta = (t: number) => {
    const owner = old.find((c) => t >= c.start - EPS && t < clipEnd(c) - EPS)
    return owner ? to.get(owner.id)! - owner.start : 0
  }
  const clips = p.clips.map((c) => {
    if (to.has(c.id)) return { ...c, trackId: main, start: to.get(c.id)! }
    return follows(p, c, main) ? { ...c, start: Math.max(0, c.start + delta(c.start)) } : c
  })
  const moved = (t: NonNullable<Project['captions']>) => ({ ...t, cues: t.cues.map((q) => shiftCue(q, delta(q.start))).sort((a, b) => a.start - b.start) })
  return { ...p, clips, captions: p.captions && moved(p.captions), ...(p.extraCaptions ? { extraCaptions: p.extraCaptions.map(moved) } : {}) }
}
