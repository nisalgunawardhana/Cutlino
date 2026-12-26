// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Built-in sound-effect library. The sounds are synthesised locally with FFmpeg (see server/sfx.ts) —
 * no third-party audio, no licences — and ingested as ordinary media tagged `meta.sfx = <id>`, so they
 * play in the preview and mix into the export like any other audio clip.
 */
import type { MediaAsset } from './types'

export interface SfxDef { id: string; label: string; description: string; volume: number
  /** Seconds between the start of the file and its "hit", so the hit can land exactly on a cut / title. */
  lead: number }

export const SFX: SfxDef[] = [
  { id: 'whoosh', label: 'Whoosh', description: 'Airy swoosh — cuts, slides, reveals.', volume: 1.0, lead: 0.35 },
  { id: 'swipe', label: 'Swipe', description: 'Short, bright swipe — quick jump cuts.', volume: 0.7, lead: 0.12 },
  { id: 'pop', label: 'Pop', description: 'Bubbly pop — titles and stickers popping in.', volume: 0.8, lead: 0 },
  { id: 'click', label: 'Click', description: 'Tiny tick — typewriter text, UI taps.', volume: 0.6, lead: 0 },
  { id: 'impact', label: 'Impact', description: 'Deep hit with a noise burst — hooks and flashes.', volume: 0.9, lead: 0 },
  { id: 'riser', label: 'Riser', description: 'Rising tension sweep — build-up before a reveal.', volume: 0.6, lead: 1.7 },
  { id: 'ding', label: 'Ding', description: 'Bright bell — highlights, giveaways, “you won”.', volume: 0.6, lead: 0 },
  { id: 'glitch', label: 'Glitch', description: 'Digital stutter — tech and gaming transitions.', volume: 0.6, lead: 0.03 },
]
export const sfxById = (id: string) => SFX.find((s) => s.id === id)

export const sfxIdOf = (m: Pick<MediaAsset, 'meta'> | undefined): string | null => (typeof m?.meta?.sfx === 'string' ? (m.meta.sfx as string) : null)

export function findSfxMedia(media: Record<string, MediaAsset | undefined> | undefined, id: string): MediaAsset | undefined {
  if (!media) return undefined
  return Object.values(media).find((m) => m && sfxIdOf(m) === id)
}
