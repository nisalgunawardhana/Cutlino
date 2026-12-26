// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import type { Project } from '@shared/types'
import { snapAxis } from '@shared/position'
import { useEditor } from '../store/editor'
import { stageItems, type StageItem } from '../lib/stage'

const SNAP_PX = 7

/** Click anything on the preview to select it, drag to move it, drag a corner to resize it. */
export const PreviewHandles: React.FC<{ project: Project }> = ({ project }) => {
  const playing = useEditor((s) => s.playing)
  const [items, setItems] = useState<StageItem[]>([])
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })

  // text and captions are sized by the browser, so follow what is actually drawn
  useEffect(() => {
    if (playing) return
    let raf = 0, last = ''
    const tick = () => {
      const next = stageItems(project)
      const sig = JSON.stringify(next.map((i) => [i.key, i.selected, i.rotation, ...[i.x, i.y, i.w, i.h].map((n) => n.toFixed(4))]))
      if (sig !== last) { last = sig; setItems(next) }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [project, playing])
  const [edit, setEdit] = useState<{ item: StageItem; cueId?: string; value: string } | null>(null)
  if (playing) return null

  const openEditor = (item: StageItem) => {
    const t = useEditor.getState().playhead
    if (item.kind === 'text') setEdit({ item, value: project.clips.find((c) => c.id === item.key)!.text!.content })
    else if (item.kind === 'captions') {
      const cue = project.captions!.cues.find((q) => t >= q.start && t < q.end)
      if (cue) setEdit({ item, cueId: cue.id, value: cue.text })
    }
  }
  const commit = () => {
    if (!edit) return
    const { item, cueId, value } = edit
    setEdit(null)
    if (!value.trim()) return
    useEditor.getState().mutate((p) => {
      if (cueId) {
        const cue = p.captions?.cues.find((q) => q.id === cueId)
        return !cue || cue.text === value ? p : { ...p, captions: { ...p.captions!, cues: p.captions!.cues.map((q) => (q.id === cueId ? { ...q, text: value, words: undefined } : q)) } }
      }
      const clip = p.clips.find((c) => c.id === item.key)
      return !clip?.text || clip.text.content === value ? p : { ...p, clips: p.clips.map((c) => (c.id === item.key ? { ...c, text: { ...c.text!, content: value } } : c)) }
    })
  }

  const start = (e: React.PointerEvent, item: StageItem, resize: boolean) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const s = useEditor.getState()
    if (item.kind === 'captions') { s.select([]); useEditor.setState({ captionsPicked: true }) } else s.select([item.key])
    const frame = (e.currentTarget as HTMLElement).closest('.preview-frame')!.getBoundingClientRect()
    const cx = frame.left + (0.5 + item.x) * frame.width, cy = frame.top + (0.5 + item.y) * frame.height
    const d0 = Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy))
    const x0 = e.clientX, y0 = e.clientY
    let moved = false
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      if (!moved) { moved = true; s.beginTxn() }
      if (resize) {
        const k = Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0
        s.mutate((p) => item.resize(p, k), { history: false })
        return
      }
      let dx = (ev.clientX - x0) / frame.width, dy = (ev.clientY - y0) / frame.height
      // Shift keeps the drag straight
      if (ev.shiftKey) { if (Math.abs(ev.clientX - x0) > Math.abs(ev.clientY - y0)) dy = 0; else dx = 0 }
      // ⌘ / Ctrl moves freely, without snapping
      const free = ev.metaKey || ev.ctrlKey
      const sx = snapAxis(item.x + dx, item.w, free ? 0 : SNAP_PX / frame.width)
      const sy = snapAxis(item.y + dy, item.h, free ? 0 : SNAP_PX / frame.height)
      setGuides({ x: sx.guide, y: sy.guide })
      s.mutate((p) => item.move(p, sx.value - item.x, sy.value - item.y), { history: false })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp)
      setGuides({ x: null, y: null })
      if (moved) s.endTxn()
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp)
  }

  const pct = (n: number) => `${n * 100}%`
  return (
    <div className="pv-handles">
      {items.map((i) => (
        <div key={i.key} data-id={i.key} data-kind={i.kind} className={`pv-box ${i.selected ? 'selected' : ''}`} title={i.name}
          style={{ left: pct(0.5 + i.x - i.w / 2), top: pct(0.5 + i.y - i.h / 2), width: pct(i.w), height: pct(i.h), transform: `rotate(${i.rotation}deg)` }}
          onPointerDown={(e) => start(e, i, false)} onDoubleClick={() => openEditor(i)}>
          {i.selected && ['nw', 'ne', 'sw', 'se'].map((h) => <span key={h} className={`crop-handle ${h}`} data-handle={h} onPointerDown={(e) => start(e, i, true)} />)}
        </div>
      ))}
      {edit && <textarea className="pv-edit" autoFocus spellCheck value={edit.value} rows={edit.value.split('\n').length + 1}
        style={{ left: pct(0.5 + edit.item.x), top: pct(0.5 + edit.item.y) }}
        onPointerDown={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} onBlur={commit} onChange={(e) => setEdit({ ...edit, value: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Escape') setEdit(null); else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit() } }} />}
      {guides.x !== null && <div className="pv-guide v" style={{ left: pct(guides.x) }} />}
      {guides.y !== null && <div className="pv-guide h" style={{ top: pct(guides.y) }} />}
    </div>
  )
}
