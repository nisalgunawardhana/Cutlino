import React from 'react'
import type { Clip, Project } from '@shared/types'
import { clipEnd } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { fitBox } from '../composition/Composition'

const SNAP_PX = 7

/** Click a picture on the preview to select it, drag to move it, drag a corner to resize it. */
export const PreviewHandles: React.FC<{ project: Project; scale: number }> = ({ project, scale }) => {
  const media = useEditor((s) => s.media)
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const selection = useEditor((s) => s.selection)
  if (playing) return null
  const { width: W, height: H } = project.settings
  const order = new Map(project.tracks.map((t, i) => [t.id, i]))
  const visible = project.clips
    .filter((c) => (c.type === 'video' || c.type === 'image') && !c.reframe && playhead >= c.start && playhead < clipEnd(c))
    .filter((c) => { const t = project.tracks.find((x) => x.id === c.trackId); return t && !t.hidden && !t.locked })
    .sort((a, b) => Number(!!a.onTop) - Number(!!b.onTop) || order.get(a.trackId)! - order.get(b.trackId)!)

  const start = (e: React.PointerEvent, c: Clip, resize: boolean, box: { w: number; h: number }) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const s = useEditor.getState()
    s.select([c.id])
    const frame = (e.currentTarget as HTMLElement).closest('.preview-frame')!.getBoundingClientRect()
    const tr = c.transform
    const cx = frame.left + (0.5 + tr.x) * W * scale, cy = frame.top + (0.5 + tr.y) * H * scale
    const d0 = Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy))
    const x0 = e.clientX, y0 = e.clientY
    let moved = false
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      if (!moved) { moved = true; s.beginTxn() }
      let next: Partial<Clip['transform']>
      if (resize) next = { scale: Math.min(10, Math.max(0.05, (tr.scale * Math.hypot(ev.clientX - cx, ev.clientY - cy)) / d0)) }
      else {
        // snap to the centre and to the edges of the frame
        const snap = (v: number, size: number, canvas: number) => {
          const edge = 0.5 - size / canvas / 2
          return [0, edge, -edge].find((t) => Math.abs(v - t) * canvas * scale < SNAP_PX) ?? v
        }
        next = { x: snap(tr.x + (ev.clientX - x0) / (W * scale), box.w, W), y: snap(tr.y + (ev.clientY - y0) / (H * scale), box.h, H) }
      }
      s.mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, transform: { ...x.transform, ...next } } : x)) }), { history: false })
    }
    const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (moved) s.endTxn() }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
  }

  return (
    <div className="pv-handles">
      {visible.map((c) => {
        const m = media[c.mediaId ?? '']
        const { bw, bh } = fitBox(m?.width || W, m?.height || H, W, H, c)
        const selected = selection.includes(c.id)
        return (
          <div key={c.id} data-id={c.id} className={`pv-box ${selected ? 'selected' : ''}`} title={c.name}
            style={{ left: ((0.5 + c.transform.x) * W - bw / 2) * scale, top: ((0.5 + c.transform.y) * H - bh / 2) * scale, width: bw * scale, height: bh * scale, transform: `rotate(${c.transform.rotation}deg)` }}
            onPointerDown={(e) => start(e, c, false, { w: bw, h: bh })}>
            {selected && ['nw', 'ne', 'sw', 'se'].map((h) => <span key={h} className={`crop-handle ${h}`} data-handle={h} onPointerDown={(e) => start(e, c, true, { w: bw, h: bh })} />)}
          </div>
        )
      })}
    </div>
  )
}
