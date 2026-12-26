// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { emptyProject, TextStyleSchema, TextAnimationSchema, defaultTextStyle } from '../shared/types'
import { TEXT_ANIMATIONS, TEXT_LOOKS, TEXT_TEMPLATES, lookOf } from '../shared/textLibrary'
import { applyCommand } from '../shared/commands'
import { buildAss } from '../server/render/ass'

describe('text library', () => {
  it('keeps the original presets and unique labels', () => {
    const labels = TEXT_TEMPLATES.map((t) => t.label)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels).toEqual(expect.arrayContaining(['Big title', 'Subtitle', 'Lower third', 'Glow title', 'Impact', 'සිංහල title', 'Typewriter']))
  })
  it('only holds valid styles and animations', () => {
    for (const l of TEXT_TEMPLATES.flatMap((t) => t.layers)) {
      expect(() => TextStyleSchema.parse({ ...defaultTextStyle(), ...l.style })).not.toThrow()
      expect(TextAnimationSchema.options).toContain(l.anim)
    }
    for (const { look } of TEXT_LOOKS) expect(lookOf({ ...defaultTextStyle(), ...look })).toEqual(look)
    expect(TEXT_ANIMATIONS.map((a) => a.value).sort()).toEqual([...TextAnimationSchema.options].sort())
  })
  it('exports every animation', () => {
    for (const animation of TextAnimationSchema.options) {
      const p = applyCommand(emptyProject('t'), { action: 'add_text', content: 'Hi', start: 0, duration: 2, style: { glow: 30 }, animation }, { media: {} })
      expect(buildAss(p, { width: 1080, height: 1920, burnCaptions: true })).toContain('Dialogue:')
    }
  })
})
