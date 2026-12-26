// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Editing actions that need the server: freeze frame, reverse, background and face blur. */
import { api } from '../api'
import { useEditor } from '../store/editor'
import { keyValue } from '@shared/effects'
import { clipEnd, reframeAt } from '@shared/timeline'
import type { Backdrop, Clip, MediaAsset, Project } from '@shared/types'
import { fitBox } from '../composition/Composition'
import { waitJob } from './aiJobs'

const st = () => useEditor.getState()
const clipOf = (id: string) => {
  const c = st().project?.clips.find((x) => x.id === id)
  if (!c?.mediaId) throw new Error('Clip not found')
  return c as Clip & { mediaId: string }
}
async function result<T>(start: () => Promise<{ job: Parameters<typeof waitJob>[0] }>): Promise<T> {
  const done = await waitJob((await start()).job)
  if (done.status !== 'done') throw new Error(done.error ?? 'Cancelled')
  return done.result as T
}
/** Runs an action and reports failure as a message instead of an unhandled error. */
export const attempt = (fn: () => Promise<unknown>) => { fn().catch((e) => st().toast('error', (e as Error).message)) }

export async function freezeFrame(clipId: string, seconds = 2) {
  const c = clipOf(clipId)
  const at = st().playhead
  if (at < c.start || at > clipEnd(c)) throw new Error('Put the playhead on this clip first')
  const frame = await api.tools.frame(c.mediaId, c.in + (at - c.start) * c.speed)
  st().upsertMedia(frame)
  st().dispatch({ action: 'insert_freeze', target: clipId, at, mediaId: frame.id, duration: seconds })
}

export async function reverseClip(clipId: string) {
  const c = clipOf(clipId)
  if (c.reversed) {
    // the reversed file runs backwards, so the stretch is measured from its other end
    const length = st().media[c.mediaId]?.duration ?? c.duration * c.speed
    const back = { mediaId: c.reversed.mediaId, in: Math.max(0, c.reversed.in + length - c.in - c.duration * c.speed) }
    st().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === clipId ? { ...x, ...back, reversed: null, reframe: null, cutout: null, subject: null } : x)) }))
    return
  }
  const { media } = await result<{ media: MediaAsset }>(() => api.tools.reverse(c.mediaId, c.in, c.in + c.duration * c.speed))
  st().upsertMedia(media)
  st().mutate((p) => ({
    ...p,
    mediaIds: [...new Set([...p.mediaIds, media.id])],
    clips: p.clips.map((x) => (x.id === clipId ? { ...x, mediaId: media.id, in: 0, reversed: { mediaId: c.mediaId, in: c.in }, reframe: null, cutout: null, subject: null } : x)),
  }))
}

/** The cut-out this needs is made in the background (see autoBackdrop.ts). */
export function setBackdrop(clipId: string, settings: Partial<Backdrop>) {
  st().dispatch({ action: 'set_backdrop', target: clipId, settings })
}
export function restoreBackground(clipId: string) {
  st().beginTxn()
  st().dispatch({ action: 'set_backdrop', target: clipId, settings: null })
  st().dispatch({ action: 'set_cutout', target: clipId, cutout: null })
  st().endTxn()
}

/** Where a point of the source picture appears in the frame, both as fractions. */
function toFrame(p: Project, c: Clip, m: MediaAsset, sx: number, sy: number, t: number) {
  const { width: W, height: H } = p.settings
  const { l, t: top, r, b } = c.transform.crop
  const u = (sx - l) / (1 - l - r), v = (sy - top) / (1 - top - b)
  if (c.reframe) {
    const sw = m.width * (1 - l - r), sh = m.height * (1 - top - b)
    const k = Math.max(W / sw, H / sh) * c.reframe.zoom
    const at = reframeAt(c.reframe.keyframes, t * c.speed)
    const clamp = (x: number, max: number) => Math.min(Math.max(x, 0), max)
    return { x: (u * sw * k - clamp(at.cx * sw * k - W / 2, sw * k - W)) / W, y: (v * sh * k - clamp(at.cy * sh * k - H / 2, sh * k - H)) / H, w: (sw * k) / W / (1 - l - r), h: (sh * k) / H / (1 - top - b) }
  }
  const scaled = { ...c, transform: { ...c.transform, scale: keyValue(c, 'scale', t, c.transform.scale) } }
  const { bw, bh } = fitBox(m.width, m.height, W, H, scaled)
  const fu = c.transform.flipH ? 1 - u : u, fv = c.transform.flipV ? 1 - v : v
  return { x: 0.5 + keyValue(c, 'x', t, c.transform.x) + ((fu - 0.5) * bw) / W, y: 0.5 + keyValue(c, 'y', t, c.transform.y) + ((fv - 0.5) * bh) / H, w: bw / W / (1 - l - r), h: bh / H / (1 - top - b) }
}

/** Follows the face (or person) in a clip and lays a moving blur over it. */
export async function blurFace(clipId: string, pixelate = 0) {
  const c = clipOf(clipId)
  const track = await result<{ keys: { t: number; cx: number; cy: number }[]; w: number; h: number }>(() => api.tools.track(c.mediaId, c.in, c.in + c.duration * c.speed))
  const p = st().project!, m = st().media[c.mediaId]
  if (!m) return
  const path = track.keys.slice(0, 80).map((k) => {
    const t = k.t / c.speed
    const at = toFrame(p, c, m, k.cx, k.cy, t)
    return { t: +t.toFixed(3), cx: Math.max(-0.5, Math.min(1.5, +at.x.toFixed(4))), cy: Math.max(-0.5, Math.min(1.5, +at.y.toFixed(4))) }
  })
  const size = toFrame(p, c, m, 0.5, 0.5, 0)
  const clamp = (v: number) => Math.max(0.05, Math.min(1, v))
  st().dispatch({ action: 'add_adjustment', start: c.start, duration: c.duration, blur: pixelate ? 0 : 0.7, region: { shape: 'ellipse', w: clamp(track.w * size.w * 1.35), h: clamp(track.h * size.h * 1.35), feather: 0.04, pixelate, path } })
}
