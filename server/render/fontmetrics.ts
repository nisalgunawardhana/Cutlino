// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * CSS sizes a font by its em square; libass sizes it by ascender + descender. This returns the factor that makes an
 * ASS font size draw glyphs as large as the browser preview does (read from the font's `head` and `OS/2` tables).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FONT_FAMILIES } from '../../shared/presets'
import { FONTS_DIR } from '../config'

export function emScale(family: string): number {
  const file = FONT_FAMILIES.find((f) => f.family === family)?.file
  if (!file) return 1
  try {
    const b = readFileSync(resolve(FONTS_DIR, file))
    const tables = new Map<string, number>()
    for (let i = 0; i < b.readUInt16BE(4); i++) tables.set(b.toString('latin1', 12 + i * 16, 16 + i * 16), b.readUInt32BE(12 + i * 16 + 8))
    const head = tables.get('head'), os2 = tables.get('OS/2')
    if (head === undefined || os2 === undefined) return 1
    return (b.readUInt16BE(os2 + 74) + b.readUInt16BE(os2 + 76)) / b.readUInt16BE(head + 18)
  } catch { return 1 }
}
