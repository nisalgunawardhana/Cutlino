// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { Clip, Project, Track } from './types'
import { uid } from './types'
import { shiftKeys } from './effects'

export const EPS = 1e-4
export const clipEnd = (c: Clip) => c.start + c.duration
/** Length of source material this clip consumes. */
export const clipSourceSpan = (c: Clip) => c.duration * c.speed
/** Source time (seconds in the media) for a given timeline time, clamped to the clip. */
export const sourceTimeAt = (c: Clip, t: number) => c.in + Math.max(0, Math.min(c.duration, t - c.start)) * c.speed

export function projectDuration(p: Pick<Project, 'clips'>): number {
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0)
}

export const trackById = (p: Pick<Project, 'tracks'>, id: string): Track | undefined => p.tracks.find((t) => t.id === id)
export const clipById = (p: Pick<Project, 'clips'>, id: string): Clip | undefined => p.clips.find((c) => c.id === id)

export function clipsOnTrack(p: Pick<Project, 'clips'>, trackId: string, exclude?: string[]): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId && !(exclude && exclude.includes(c.id))).sort((a, b) => a.start - b.start)
}

/** Active clips at time t (inclusive start, exclusive end). */
export function activeClipsAt(p: Pick<Project, 'clips'>, t: number): Clip[] {
  return p.clips.filter((c) => t >= c.start - EPS && t < clipEnd(c) - EPS)
}

/** First free start >= desired on a track for a clip of `duration`, without overlapping. */
export function findFreeStart(p: Pick<Project, 'clips'>, trackId: string, desired: number, duration: number, exclude: string[] = []): number {
  const list = clipsOnTrack(p, trackId, exclude)
  let s = Math.max(0, desired)
  for (const c of list) {
    if (s + duration <= c.start + EPS) break
    if (s < clipEnd(c) - EPS) s = clipEnd(c)
  }
  return s
}

export function wouldOverlap(p: Pick<Project, 'clips'>, trackId: string, start: number, duration: number, exclude: string[] = []): boolean {
  return clipsOnTrack(p, trackId, exclude).some((c) => start < clipEnd(c) - EPS && start + duration > c.start + EPS)
}

/** Re-bases reframe keyframes after the clip's start moved by `off` source-seconds (split / trim). Negative times are valid: interpolation clamps. */
export const shiftReframe = <R extends { keyframes: { t: number; cx: number; cy: number }[] }>(r: R, off: number): R => ({ ...r, keyframes: r.keyframes.map((k) => ({ ...k, t: +(k.t - off).toFixed(4) })) })

/** Split one clip at timeline time `at`. Returns [left, right] or null when `at` is not strictly inside. */
export function splitClipAt(c: Clip, at: number): [Clip, Clip] | null {
  if (at <= c.start + 0.04 || at >= clipEnd(c) - 0.04) return null
  const leftDur = at - c.start
  const left: Clip = { ...c, duration: leftDur, transitionOut: null }
  const right: Clip = {
    ...shiftKeys(c, leftDur),
    id: uid('clp'),
    start: at,
    duration: c.duration - leftDur,
    in: c.in + leftDur * c.speed,
    transitionIn: null,
    audio: { ...c.audio, fadeIn: 0 },
  }
  left.audio = { ...c.audio, fadeOut: 0 }
  if (c.reframe) {
    // keep keyframes in the same *source-relative* timebase for both halves
    right.reframe = shiftReframe(c.reframe, leftDur * c.speed)
  }
  return [left, right]
}

/** Snap a time to nearby clip edges / playhead. Returns snapped value (or the input). */
export function snapTime(p: Pick<Project, 'clips'>, t: number, threshold: number, extra: number[] = [], exclude: string[] = []): number {
  let best = t
  let bestD = threshold
  const consider = (v: number) => {
    const d = Math.abs(v - t)
    if (d < bestD) { bestD = d; best = v }
  }
  consider(0)
  extra.forEach(consider)
  for (const c of p.clips) {
    if (exclude.includes(c.id)) continue
    consider(c.start)
    consider(clipEnd(c))
  }
  return best
}

/** Interpolated reframe centre at clip-local source time (seconds into clip before speed). */
export function reframeAt(keys: { t: number; cx: number; cy: number }[], t: number): { cx: number; cy: number } {
  if (keys.length === 0) return { cx: 0.5, cy: 0.5 }
  if (t <= keys[0].t) return { cx: keys[0].cx, cy: keys[0].cy }
  const last = keys[keys.length - 1]
  if (t >= last.t) return { cx: last.cx, cy: last.cy }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (t >= a.t && t <= b.t) {
      const k = (t - a.t) / Math.max(EPS, b.t - a.t)
      return { cx: a.cx + (b.cx - a.cx) * k, cy: a.cy + (b.cy - a.cy) * k }
    }
  }
  return { cx: last.cx, cy: last.cy }
}

export const fmtTime = (s: number, fps = 30): string => {
  if (!isFinite(s)) s = 0
  const sign = s < 0 ? '-' : ''
  s = Math.abs(s)
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const f = Math.floor((s - Math.floor(s)) * fps)
  return `${sign}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(f).padStart(2, '0')}`
}

/** True when the sound of this video clip already sits on an audio track, lined up with it. */
export function hasDetachedAudio(p: Pick<Project, 'clips'>, c: Project['clips'][number]): boolean {
  return c.audio.muted && p.clips.some((a) => a.type === 'audio' && a.mediaId === c.mediaId && Math.abs(a.start - c.start) < 0.05 && Math.abs(a.in - c.in) < 0.05)
}

/** True when this clip moves together with the other half (picture or sound) of the same footage. */
export function isLinkedAV(p: Pick<Project, 'clips'>, c: Project['clips'][number]): boolean {
  if (!c.group || (c.type !== 'video' && c.type !== 'audio')) return false
  const other = c.type === 'video' ? 'audio' : 'video'
  return p.clips.some((o) => o.group === c.group && o.type === other && o.mediaId === c.mediaId)
}
