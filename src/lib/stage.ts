// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Everything that can be moved on the preview — pictures, text and captions — behind one interface. */
import type { Clip, MediaAsset, Project } from '@shared/types'
import { clipEnd } from '@shared/timeline'
import { isBehind } from '@shared/behind'
import { anchorOffset, type Anchor } from '@shared/position'
import { fitBox } from '../composition/Composition'
import { useEditor } from '../store/editor'

export interface StageItem {
  key: string
  kind: 'picture' | 'text' | 'captions'
  name: string
  /** visible centre (offset from the frame centre) and size, all in fractions of the frame */
  x: number; y: number; w: number; h: number
  rotation: number
  selected: boolean
  /** shift by this much from where it was when the item was read */
  move(p: Project, dx: number, dy: number): Project
  /** grow by `k` from the size it had when the item was read */
  resize(p: Project, k: number): Project
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const patchClip = (p: Project, id: string, t: Partial<Clip['transform']>): Project => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, transform: { ...c.transform, ...t } } : c)) })

/** Bounding box of rendered elements, relative to the preview frame. */
function measure(frame: DOMRect, els: NodeListOf<Element>) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity
  els.forEach((el) => {
    const q = el.getBoundingClientRect()
    if (!q.width || !q.height) return
    l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom)
  })
  if (r < l) return null
  return { x: (l + r) / 2 / frame.width - frame.left / frame.width - 0.5, y: (t + b) / 2 / frame.height - frame.top / frame.height - 0.5, w: (r - l) / frame.width, h: (b - t) / frame.height }
}

/** Items on screen at the playhead, bottom-most first (the same order the preview draws them). */
export function stageItems(project: Project): StageItem[] {
  const el = document.querySelector('.preview-frame')
  if (!el) return []
  const frame = el.getBoundingClientRect()
  if (!frame.width) return []
  const { media, playhead, selection, captionsPicked } = useEditor.getState()
  const { width: W, height: H } = project.settings
  const order = new Map(project.tracks.map((t, i) => [t.id, i]))
  const live = project.clips.filter((c) => {
    const t = project.tracks.find((x) => x.id === c.trackId)
    return t && !t.hidden && !t.locked && playhead >= c.start && playhead < clipEnd(c)
  })
  const pictures = live
    .filter((c) => (c.type === 'video' || c.type === 'image') && !c.reframe)
    .sort((a, b) => order.get(a.trackId)! - order.get(b.trackId)!)
  const onTop = (c: Clip) => !!c.onTop && !isBehind(project, c)

  const picture = (c: Clip): StageItem => {
    const m: MediaAsset | undefined = media[c.mediaId ?? '']
    const { bw, bh } = fitBox(m?.width || W, m?.height || H, W, H, c)
    const tr = c.transform
    return {
      key: c.id, kind: 'picture', name: c.name, x: tr.x, y: tr.y, w: bw / W, h: bh / H, rotation: tr.rotation, selected: selection.includes(c.id),
      move: (p, dx, dy) => patchClip(p, c.id, { x: tr.x + dx, y: tr.y + dy }),
      resize: (p, k) => patchClip(p, c.id, { scale: clamp(tr.scale * k, 0.05, 10) }),
    }
  }

  const text = (c: Clip): StageItem[] => {
    const box = measure(frame, el.querySelectorAll(`[data-text-id="${c.id}"]`))
    if (!box) return []
    const tr = c.transform
    // the box is measured on screen, so it already includes any rotation
    return [{
      key: c.id, kind: 'text', name: c.text!.content.split('\n')[0], ...box, rotation: 0, selected: selection.includes(c.id),
      move: (p, dx, dy) => patchClip(p, c.id, { x: tr.x + dx, y: tr.y + dy }),
      resize: (p, k) => patchClip(p, c.id, { scale: clamp(tr.scale * k, 0.05, 10) }),
    }]
  }

  const captions = (): StageItem[] => {
    const st = project.captions?.style
    if (!st || !project.captions!.visible) return []
    const box = measure(frame, el.querySelectorAll('[data-caption-text]'))
    if (!box) return []
    const px = st.positionX ?? 0
    const style = (p: Project, patch: Partial<typeof st>): Project => (p.captions ? { ...p, captions: { ...p.captions, style: { ...p.captions.style, ...patch } } } : p)
    return [{
      key: 'captions', kind: 'captions', name: 'Captions (all of them)', ...box, rotation: 0, selected: captionsPicked,
      move: (p, dx, dy) => style(p, { positionX: clamp(px + dx, -0.45, 0.45), positionY: clamp(st.positionY + dy, 0, 1) }),
      resize: (p, k) => style(p, { size: Math.round(clamp(st.size * k, 10, 300)) }),
    }]
  }

  return [
    ...pictures.filter((c) => !onTop(c)).map(picture),
    ...live.filter((c) => c.type === 'text' && c.text).flatMap(text),
    ...captions(),
    ...pictures.filter(onTop).map(picture),
  ]
}

const selectedItems = () => {
  const { project } = useEditor.getState()
  return project ? stageItems(project).filter((i) => i.selected) : []
}

/** Aligns the selection to a spot of the frame; `null` leaves that axis alone. One undo step. */
export function alignSelection(col: Anchor | null, row: Anchor | null) {
  const items = selectedItems()
  if (!items.length) return false
  useEditor.getState().mutate((p) => items.reduce((q, i) => i.move(q, col === null ? 0 : anchorOffset(col, i.w) - i.x, row === null ? 0 : anchorOffset(row, i.h) - i.y), p))
  return true
}

/** Moves the selection by a number of output pixels. */
export function nudgeSelection(px: number, py: number) {
  const items = selectedItems()
  if (!items.length) return false
  const s = useEditor.getState()
  const { width: W, height: H } = s.project!.settings
  s.mutate((p) => items.reduce((q, i) => i.move(q, px / W, py / H), p))
  return true
}
