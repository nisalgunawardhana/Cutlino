// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { anchorOffset, snapAxis, SAFE_MARGIN } from '../shared/position'

describe('positioning', () => {
  it('snaps to the centre and draws the guide there', () => {
    expect(snapAxis(0.004, 0.2, 0.01)).toEqual({ value: 0, guide: 0.5 })
  })
  it('snaps to the frame edge and the safe margin', () => {
    expect(snapAxis(0.399, 0.2, 0.01)).toEqual({ value: 0.4, guide: 1 })
    const m = snapAxis(-0.352, 0.2, 0.01)
    expect(m.value).toBeCloseTo(-(0.4 - SAFE_MARGIN))
    expect(m.guide).toBe(SAFE_MARGIN)
  })
  it('leaves the value alone away from any target, or when snapping is off', () => {
    expect(snapAxis(0.2, 0.2, 0.01)).toEqual({ value: 0.2, guide: null })
    expect(snapAxis(0.001, 0.2, 0)).toEqual({ value: 0.001, guide: null })
  })
  it('aligns inside the safe margin and keeps oversized items centred', () => {
    expect(anchorOffset(-1, 0.2)).toBeCloseTo(-0.35)
    expect(anchorOffset(1, 0.2)).toBeCloseTo(0.35)
    expect(anchorOffset(0, 0.2)).toBeCloseTo(0)
    expect(anchorOffset(1, 1.5)).toBe(0)
  })
})
