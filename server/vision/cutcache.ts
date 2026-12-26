// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Cut-outs are expensive, so one that was made is never made again: before a job starts, look for a saved cut-out of the
 * same footage that covers the requested stretch — after a reload, an undo, in a copied project or a different one.
 */
import type { Cutout, MediaAsset } from '../../shared/types'
import { media, projects } from '../store'

export interface SavedCutout { cutout: Cutout; media: MediaAsset[] }

export function findCutout(mediaId: string, from: number, to: number, model: string): SavedCutout | null {
  // recorded on the matte itself; cut-outs made before that are found through the projects that use them
  const recorded = media.list().flatMap((m) => (m.parentId === mediaId && m.meta?.cutout ? [m.meta.cutout as Cutout] : []))
  const used = projects.list().flatMap((p: any) => (projects.get(p.id)?.clips ?? []).flatMap((c) => [c.subject, c.cutout]))
  for (const c of [...recorded, ...used]) {
    if (!c || c.model !== model || from < c.from - 0.05 || to > c.to + 0.05) continue
    const preview = media.get(c.previewMediaId), matte = media.get(c.matteMediaId)
    if (preview?.parentId === mediaId && matte?.parentId === mediaId) return { cutout: c, media: [preview, matte] }
  }
  return null
}
