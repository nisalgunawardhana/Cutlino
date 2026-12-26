// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Crop-box geometry. Crop = fraction cut from each edge; CropRect = the part that is kept. Both are relative to the source frame (0..1). */
export interface Crop { l: number; t: number; r: number; b: number }
export interface CropRect { x: number; y: number; w: number; h: number }
export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

/** Smallest share of the source that can be kept on either axis (matches the 0.95 per-edge limit of the project schema). */
export const MIN_KEEP = 0.05

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
const round = (v: number) => Math.round(v * 10000) / 10000

export const cropToRect = (c: Crop): CropRect => ({ x: c.l, y: c.t, w: 1 - c.l - c.r, h: 1 - c.t - c.b })
export const rectToCrop = (r: CropRect): Crop => ({
  l: round(Math.max(0, r.x)), t: round(Math.max(0, r.y)), r: round(Math.max(0, 1 - r.x - r.w)), b: round(Math.max(0, 1 - r.y - r.h)),
})

/** Keeps opposite edges from crossing: when they cut more than the frame allows, both are scaled down together. */
export function normalizeCrop(c: Crop): Crop {
  const pair = (a: number, b: number) => {
    const sum = a + b, max = 1 - MIN_KEEP
    return sum > max + 1e-9 ? [round((a * max) / sum), round((b * max) / sum)] : [a, b]
  }
  const [l, r] = pair(c.l, c.r), [t, b] = pair(c.t, c.b)
  return { l, t, r, b }
}

/** Largest box with width/height = `ratio` (in normalised units), centred as close to `around` as the frame allows. */
export function ratioRect(ratio: number, around: CropRect): CropRect {
  const w = ratio >= 1 ? 1 : ratio, h = ratio >= 1 ? 1 / ratio : 1
  return { x: clamp(around.x + around.w / 2 - w / 2, 0, 1 - w), y: clamp(around.y + around.h / 2 - h / 2, 0, 1 - h), w, h }
}

/** New box after dragging `handle` by (dx, dy) from `start`. `ratio` locks width/height (normalised units); null = free. */
export function dragRect(start: CropRect, handle: CropHandle, dx: number, dy: number, ratio: number | null): CropRect {
  if (handle === 'move') return { ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) }
  const west = handle.includes('w'), east = handle.includes('e'), north = handle.includes('n'), south = handle.includes('s')
  let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h
  if (ratio === null) {
    if (west) x0 = clamp(x0 + dx, 0, x1 - MIN_KEEP)
    if (east) x1 = clamp(x1 + dx, x0 + MIN_KEEP, 1)
    if (north) y0 = clamp(y0 + dy, 0, y1 - MIN_KEEP)
    if (south) y1 = clamp(y1 + dy, y0 + MIN_KEEP, 1)
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }
  // locked ratio: the opposite edge/corner stays put; a single edge grows the other axis evenly around its centre
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const availW = west ? x1 : east ? 1 - x0 : 2 * Math.min(cx, 1 - cx)
  const availH = north ? y1 : south ? 1 - y0 : 2 * Math.min(cy, 1 - cy)
  const wantW = start.w + (west ? -dx : east ? dx : 0)
  const wantH = start.h + (north ? -dy : south ? dy : 0)
  const want = (west || east) && (north || south) ? Math.max(wantW, wantH * ratio) : west || east ? wantW : wantH * ratio
  const maxW = Math.min(availW, availH * ratio)
  const w = clamp(want, Math.min(maxW, Math.max(MIN_KEEP, MIN_KEEP * ratio)), maxW), h = w / ratio
  return { x: west ? x1 - w : east ? x0 : cx - w / 2, y: north ? y1 - h : south ? y0 : cy - h / 2, w, h }
}
