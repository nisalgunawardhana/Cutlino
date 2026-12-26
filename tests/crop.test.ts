// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { cropToRect, dragRect, MIN_KEEP, normalizeCrop, ratioRect, rectToCrop, type CropHandle } from '../shared/crop'

const full = { x: 0, y: 0, w: 1, h: 1 }
const HANDLES: CropHandle[] = ['move', 'n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

describe('crop geometry', () => {
  it('round-trips between edge crop and kept box', () => {
    const c = { l: 0.1, t: 0.2, r: 0.3, b: 0.05 }
    expect(rectToCrop(cropToRect(c))).toEqual(c)
  })

  it('never lets opposite edges cross', () => {
    const c = normalizeCrop({ l: 0.9, t: 0, r: 0.9, b: 0.2 })
    expect(c.l + c.r).toBeCloseTo(1 - MIN_KEEP, 3)
    expect(c.b).toBe(0.2)
  })

  it('fits the largest box of a ratio around the current centre', () => {
    expect(ratioRect(0.5, full)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 })
    expect(ratioRect(2, { x: 0, y: 0.7, w: 0.2, h: 0.2 })).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 })
  })

  it('moves the box without leaving the frame', () => {
    expect(dragRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'move', 9, -9, null)).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 })
  })

  it('stays inside the frame, above the minimum size, and on ratio for any drag', () => {
    const start = { x: 0.2, y: 0.3, w: 0.4, h: 0.2 }
    for (const h of HANDLES) for (const dx of [-2, -0.1, 0.1, 2]) for (const dy of [-2, -0.1, 0.1, 2]) for (const ratio of [null, 2]) {
      const r = dragRect(start, h, dx, dy, ratio)
      expect(r.x).toBeGreaterThanOrEqual(-1e-9)
      expect(r.y).toBeGreaterThanOrEqual(-1e-9)
      expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9)
      expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9)
      expect(Math.min(r.w, r.h)).toBeGreaterThanOrEqual(MIN_KEEP - 1e-9)
      if (ratio) expect(r.w / r.h).toBeCloseTo(ratio, 6)
    }
  })
})
