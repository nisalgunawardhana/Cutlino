// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Applying caption templates, from a click or a drop on the preview. */
import { useEditor } from '../store/editor'

export const CAPTION_DRAG_TYPE = 'application/x-virello-caption-style'

/** `pos` is where the template was dropped, as an offset from the frame centre in fractions of the frame. */
export function applyCaptionPreset(preset: string, pos?: { x: number; y: number }) {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const settings = pos && { positionX: clamp(pos.x, -0.45, 0.45), positionY: clamp(pos.y + 0.55, 0, 1) }
  useEditor.getState().dispatch({ action: 'set_caption_style', preset, settings })
}
