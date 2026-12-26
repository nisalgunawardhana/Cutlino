// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Layer order. Video tracks are the layers: a later track in `project.tracks` is drawn on top.
 * The main track is never a destination — its clips are magnetic and would be re-packed.
 */
import type { Clip, Project, Track } from './types'
import { uid } from './types'
import { clipEnd, EPS, wouldOverlap } from './timeline'
import { mainTrackId } from './magnet'

export type Arrange = 'front' | 'forward' | 'backward' | 'back'

const isPicture = (c: Clip) => c.type === 'video' || c.type === 'image' || c.type === 'background'

/** Moves one clip up or down past the pictures that are on screen at the same time. Returns `p` when there is nothing to pass. */
export function arrangeClip(p: Project, clipId: string, to: Arrange): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  const main = mainTrackId(p)
  if (!clip || !isPicture(clip) || clip.trackId === main) return p
  const layers = p.tracks.filter((t) => t.kind === 'video')
  const index = (id: string) => layers.findIndex((t) => t.id === id)
  const mine = index(clip.trackId)
  const up = to === 'front' || to === 'forward'
  // layers holding something that shows together with this clip, on the side we are heading for
  const others = p.clips
    .filter((c) => c.id !== clipId && isPicture(c) && c.start < clipEnd(clip) - EPS && clipEnd(c) > clip.start + EPS)
    .map((c) => index(c.trackId))
    .filter((i) => (up ? i > mine : i < mine))
    .sort((a, b) => (up ? a - b : b - a))
  if (!others.length) return p
  const all = to === 'front' || to === 'back'
  const pass = all ? others[others.length - 1] : others[0]
  const limit = all ? (up ? layers.length : -1) : others.find((i) => i !== pass) ?? (up ? layers.length : -1)

  const step = up ? 1 : -1
  const usable = (t: Track) => t.id !== main && !t.locked && !t.hidden && !wouldOverlap(p, t.id, clip.start, clip.duration, [clipId])
  let trackId: string | undefined
  for (let i = pass + step; i !== limit && i >= 0 && i < layers.length; i += step) if (usable(layers[i])) { trackId = layers[i].id; break }

  let tracks = p.tracks
  if (!trackId) {
    trackId = uid('v')
    const track: Track = { id: trackId, kind: 'video', name: `Video ${layers.length + 1}`, muted: false, hidden: false, locked: false }
    const at = tracks.indexOf(layers[pass]) + (up ? 1 : 0)
    tracks = [...tracks.slice(0, at), track, ...tracks.slice(at)]
  }
  return { ...p, tracks, clips: p.clips.map((c) => (c.id === clipId ? { ...c, trackId: trackId! } : c)) }
}

/** Gives video layer `trackId` the position of layer `ontoId`; the ones between shift over. */
export function moveTrack(p: Project, trackId: string, ontoId: string): Project {
  const from = p.tracks.findIndex((t) => t.id === trackId), to = p.tracks.findIndex((t) => t.id === ontoId)
  if (from < 0 || to < 0 || from === to || p.tracks[from].kind !== 'video' || p.tracks[to].kind !== 'video') return p
  const tracks = [...p.tracks]
  tracks.splice(to, 0, ...tracks.splice(from, 1))
  return { ...p, tracks }
}
