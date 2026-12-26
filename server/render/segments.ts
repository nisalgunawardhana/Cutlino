// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Splits a long timeline into passes that each open only a few inputs, to keep export memory flat.
 * Only pictures are split. Audio is mixed once for the whole timeline, and captions/text are drawn from the
 * full-length subtitle script (shifted in time), so neither is affected by where a pass ends.
 */
import { clipEnd, shiftReframe } from '../../shared/timeline'
import { shiftKeys } from '../../shared/effects'
import type { Clip } from '../../shared/types'

export interface Window { from: number; to: number }
export interface Span { start: number; end: number }

/** The part of a picture clip that falls inside the window, in window time. Null when none of it does. */
export function sliceClip(c: Clip, w: Window, fps: number): Clip | null {
  const start = Math.max(c.start, w.from), end = Math.min(clipEnd(c), w.to)
  if (end - start < 0.5 / fps) return null
  const lead = start - c.start
  const timed = c.type === 'video'
  return {
    ...shiftKeys(c, lead),
    start: start - w.from,
    duration: end - start,
    in: timed ? c.in + lead * c.speed : c.in,
    reframe: c.reframe && timed && lead > 0 ? shiftReframe(c.reframe, lead * c.speed) : c.reframe,
    transitionIn: lead > 1e-6 ? null : c.transitionIn,
    transitionOut: clipEnd(c) - end > 1e-6 ? null : c.transitionOut,
  }
}

/** Stretches a pass boundary must not fall inside: a transition cut in half would play differently. */
export function transitionSpans(clips: Clip[]): Span[] {
  return clips.flatMap((c) => [
    ...(c.transitionIn ? [{ start: c.start, end: c.start + c.transitionIn.duration }] : []),
    ...(c.transitionOut ? [{ start: clipEnd(c) - c.transitionOut.duration, end: clipEnd(c) }] : []),
  ])
}

/**
 * Frame-aligned windows covering 0…duration, each with at most `maxClips` pictures where the timeline allows it.
 * Passes end on clip edges only.
 */
export function planSegments(clips: Clip[], duration: number, fps: number, maxClips: number, avoid: Span[] = []): Window[] {
  const last = Math.max(1, Math.ceil(duration * fps - 1e-6))
  const blocked = [...avoid, ...transitionSpans(clips)]
  const edges = [...new Set(clips.flatMap((c) => [Math.round(c.start * fps), Math.round(clipEnd(c) * fps)]))]
    .filter((f) => f > 0 && f < last && !blocked.some((s) => f / fps > s.start + 1e-6 && f / fps < s.end - 1e-6))
    .sort((a, b) => a - b)
  const count = (a: number, b: number) => clips.filter((c) => sliceClip(c, { from: a / fps, to: b / fps }, fps)).length
  const out: Window[] = []
  let from = 0
  while (from < last) {
    const ahead = [...edges.filter((f) => f > from), last]
    let to = ahead[0]
    for (const f of ahead) { if (count(from, f) > maxClips) break; to = f }
    out.push({ from: from / fps, to: to / fps })
    from = to
  }
  return out
}
