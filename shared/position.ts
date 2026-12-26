// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Positioning maths shared by everything that can be placed on the preview.
 * A position is the centre of the item as an offset from the frame centre, in fractions of the frame (0 = centred).
 */

/** Gap kept from the frame edge by the margin snap and the alignment grid. */
export const SAFE_MARGIN = 0.05

/** -1 = left / top, 0 = centre, 1 = right / bottom. */
export type Anchor = -1 | 0 | 1

/** Where the centre of an item of `size` (fraction of the frame) goes to sit on that side. */
export const anchorOffset = (a: Anchor, size: number) => a * Math.max(0, 0.5 - SAFE_MARGIN - size / 2)

/**
 * Snaps one axis to the centre, the safe margins and the frame edges.
 * `guide` is where to draw the alignment line (0‥1 across the frame), or null when nothing snapped.
 */
export function snapAxis(v: number, size: number, threshold: number): { value: number; guide: number | null } {
  const edge = 0.5 - size / 2
  const targets: [value: number, guide: number][] = [
    [0, 0.5],
    [edge - SAFE_MARGIN, 1 - SAFE_MARGIN], [-(edge - SAFE_MARGIN), SAFE_MARGIN],
    [edge, 1], [-edge, 0],
  ]
  let best: [number, number] | null = null
  for (const t of targets) if (Math.abs(v - t[0]) < threshold && (!best || Math.abs(v - t[0]) < Math.abs(v - best[0]))) best = t
  return best ? { value: best[0], guide: best[1] } : { value: v, guide: null }
}
