// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Screen layouts for an item placed above the main video: split screen, picture-in-picture, full.
 * Split layouts also move the main video into the other half, only for the time the item is on screen.
 */
import type { Clip, ClipLayout, MediaAsset, Project, Transform } from './types'
import { defaultTransform } from './types'
import { clipEnd, splitClipAt } from './timeline'
import { mainTrackId } from './magnet'

export const LAYOUTS = ['split-left', 'split-right', 'split-top', 'split-bottom', 'pip-tl', 'pip-tr', 'pip-bl', 'pip-br', 'full'] as const
export type LayoutKind = (typeof LAYOUTS)[number]

type Media = Record<string, MediaAsset | undefined>
interface Region { x: number; y: number; w: number; h: number }

const HALVES: Record<string, [item: Region, main: Region]> = {
  'split-left': [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }],
  'split-right': [{ x: 0.5, y: 0, w: 0.5, h: 1 }, { x: 0, y: 0, w: 0.5, h: 1 }],
  'split-top': [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }],
  'split-bottom': [{ x: 0, y: 0.5, w: 1, h: 0.5 }, { x: 0, y: 0, w: 1, h: 0.5 }],
}

/** Transform that puts a source into `r` (fractions of the canvas): `fill` crops to cover it, otherwise the whole picture is shown. */
function place(src: { width: number; height: number }, canvas: { width: number; height: number }, r: Region, fill: boolean, base: Transform): Transform {
  const sw = src.width || canvas.width, sh = src.height || canvas.height
  const rw = r.w * canvas.width, rh = r.h * canvas.height
  const crop = fill ? { l: 0, t: 0, r: 0, b: 0 } : { ...base.crop }
  if (fill) {
    const want = rw / rh, have = sw / sh
    if (have > want) crop.l = crop.r = Math.min(0.475, (1 - want / have) / 2)
    else crop.t = crop.b = Math.min(0.475, (1 - have / want) / 2)
  }
  const cw = sw * (1 - crop.l - crop.r), ch = sh * (1 - crop.t - crop.b)
  const contain = Math.min(canvas.width / cw, canvas.height / ch)
  const scale = Math.min(10, Math.max(0.05, Math.min(rw / (cw * contain), rh / (ch * contain))))
  return { ...base, crop, fit: 'contain', scale, x: r.x + r.w / 2 - 0.5, y: r.y + r.h / 2 - 0.5, rotation: 0 }
}

function itemTransform(p: Project, clip: Clip, src: { width: number; height: number }, kind: LayoutKind, fill: boolean): Transform {
  const canvas = p.settings, base = clip.transform
  const framed = !!clip.frame
  if (kind.startsWith('split-')) {
    const h = HALVES[kind][0]
    // leave room around the picture for its frame
    const region = framed ? { x: h.x + h.w * 0.05, y: h.y + h.h * 0.08, w: h.w * 0.9, h: h.h * 0.84 } : h
    return place(src, canvas, region, fill && !framed, base)
  }
  if (kind === 'full') return place(src, canvas, framed ? { x: 0.04, y: 0.07, w: 0.92, h: 0.86 } : { x: 0, y: 0, w: 1, h: 1 }, fill && !framed, base)
  const t = place(src, canvas, { x: 0, y: 0, w: 0.34, h: 0.34 }, false, base)
  // size of the placed picture, to sit it a fixed margin from the corner
  const cw = (src.width || canvas.width) * (1 - t.crop.l - t.crop.r), ch = (src.height || canvas.height) * (1 - t.crop.t - t.crop.b)
  const k = Math.min(canvas.width / cw, canvas.height / ch) * t.scale
  const w = (cw * k) / canvas.width, h = (ch * k) / canvas.height
  const margin = (framed ? 0.06 : 0.035) * Math.min(canvas.width, canvas.height)
  const mx = margin / canvas.width, my = margin / canvas.height
  return { ...t, x: kind.endsWith('l') ? mx + w / 2 - 0.5 : 0.5 - mx - w / 2, y: kind[4] === 't' ? my + h / 2 - 0.5 : 0.5 - my - h / 2 }
}

const restore = (c: Clip): Clip => (c.layout ? { ...c, transform: c.layout.prev, reframe: c.layout.reframe, layout: null } : c)
/** Undoes a layout: every clip it touched gets its previous position back. */
export const clearLayout = (p: Project, owner: string): Project => ({ ...p, clips: p.clips.map((c) => (c.layout?.owner === owner ? restore(c) : c)) })

export function applyLayout(p0: Project, clipId: string, kind: LayoutKind, fill: boolean, media: Media): Project {
  let p = clearLayout(p0, clipId)
  const main = mainTrackId(p)
  const clip = p.clips.find((c) => c.id === clipId)
  if (!clip || (clip.type !== 'video' && clip.type !== 'image')) throw new Error('Select a video or image')
  if (clip.trackId === main) throw new Error('Layouts are for items above the main video — move this clip to another video track')
  const src = (c: Clip) => media[c.mediaId ?? ''] ?? p.settings
  const tag = (c: Clip): ClipLayout => ({ owner: clipId, kind, fill, prev: c.transform, reframe: c.reframe })
  const item: Clip = { ...clip, layout: tag(clip), transform: itemTransform(p, clip, src(clip), kind, fill), reframe: null }
  p = { ...p, clips: p.clips.map((c) => (c.id === clipId ? item : c)) }
  if (!kind.startsWith('split-')) return p

  const a = clip.start, b = clipEnd(clip)
  const region = HALVES[kind][1]
  const clips: Clip[] = []
  for (const c0 of p.clips) {
    if (c0.trackId !== main || (c0.type !== 'video' && c0.type !== 'image') || clipEnd(c0) <= a + 0.05 || c0.start >= b - 0.05) { clips.push(c0); continue }
    let pieces = [c0]
    for (const at of [a, b]) pieces = pieces.flatMap((c) => splitClipAt(c, at) ?? [c])
    for (const c of pieces) {
      const inside = c.start >= a - 0.05 && clipEnd(c) <= b + 0.05
      const clean = restore(c)
      clips.push(inside ? { ...clean, layout: tag(clean), reframe: null, transform: place(src(clean), p.settings, region, true, { ...defaultTransform(), flipH: clean.transform.flipH, flipV: clean.transform.flipV, opacity: clean.transform.opacity }) } : c)
    }
  }
  return { ...p, clips }
}

/** Keeps split screens in step after an edit: the main video follows its item when it is moved, trimmed or deleted. */
export function syncLayouts(p0: Project, media: Media): Project {
  let p = p0
  const main = mainTrackId(p)
  const items = new Map(p.clips.filter((c) => c.layout && c.layout.owner === c.id && c.trackId !== main).map((c) => [c.id, c]))
  for (const c of p0.clips) if (c.layout && !items.has(c.layout.owner)) p = clearLayout(p, c.layout.owner)
  for (const item of items.values()) {
    const kind = item.layout!.kind as LayoutKind
    if (!kind.startsWith('split-')) continue
    const a = item.start, b = clipEnd(item)
    const stale = p.clips.some((c) => {
      if (c.trackId !== main || (c.type !== 'video' && c.type !== 'image')) return false
      const mine = c.layout?.owner === item.id
      const inside = c.start >= a - 0.05 && clipEnd(c) <= b + 0.05
      const overlaps = c.start < b - 0.05 && clipEnd(c) > a + 0.05
      return mine ? !inside : overlaps && !c.layout
    })
    if (stale) p = applyLayout(p, item.id, kind, item.layout!.fill, media)
  }
  return p
}
