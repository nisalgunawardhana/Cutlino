// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useRef, useState } from 'react'
import type { Clip, MediaAsset } from '@shared/types'
import { cropToRect, dragRect, ratioRect, rectToCrop, type CropHandle, type CropRect } from '@shared/crop'
import { fmtTime } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { mediaSrc } from '../composition/Composition'

const RATIOS: { id: string; label: string; value: number | 'original' | null }[] = [
  { id: 'free', label: 'Free', value: null }, { id: 'original', label: 'Original', value: 'original' },
  { id: '9:16', label: '9:16', value: 9 / 16 }, { id: '16:9', label: '16:9', value: 16 / 9 }, { id: '1:1', label: '1:1', value: 1 },
  { id: '4:5', label: '4:5', value: 4 / 5 }, { id: '4:3', label: '4:3', value: 4 / 3 },
]
const HANDLES: Exclude<CropHandle, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const FULL: CropRect = { x: 0, y: 0, w: 1, h: 1 }

/** Full-frame crop tool shown over the preview. Edits a local draft; the project changes only on Apply. */
export const CropEditor: React.FC<{ clip: Clip; media: MediaAsset }> = ({ clip: c, media }) => {
  const { flipH, flipV, crop } = c.transform
  const srcW = media.width || 16, srcH = media.height || 9
  // The frame is shown the way the viewer sees it, so a flipped clip is mirrored here and mirrored back on Apply.
  const mirror = (r: CropRect): CropRect => ({ ...r, x: flipH ? 1 - r.x - r.w : r.x, y: flipV ? 1 - r.y - r.h : r.y })
  const [rect, setRect] = useState(() => mirror(cropToRect(crop)))
  const [ratioId, setRatioId] = useState('free')
  const [time, setTime] = useState(() => Math.min(Math.max(useEditor.getState().playhead - c.start, 0), c.duration))
  const [area, setArea] = useState({ w: 0, h: 0 })
  const areaRef = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const drag = useRef<{ handle: CropHandle; px: number; py: number; rect: CropRect } | null>(null)

  const ratioValue = RATIOS.find((r) => r.id === ratioId)!.value
  /** locked width/height in normalised source units (null = free) */
  const lock = ratioValue === null ? null : ratioValue === 'original' ? 1 : (ratioValue * srcH) / srcW
  const sourceTime = c.in + Math.min(time, Math.max(0, c.duration - 0.04)) * c.speed
  const seekVideo = () => { if (video.current) video.current.currentTime = sourceTime }
  useEffect(seekVideo, [sourceTime])

  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth - 40, h: el.clientHeight - 40 }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const close = () => useEditor.getState().closeCrop()
  const apply = () => {
    const next = rectToCrop(mirror(rect))
    if (next.l !== crop.l || next.t !== crop.t || next.r !== crop.r || next.b !== crop.b) useEditor.getState().dispatch({ action: 'set_transform', target: c.id, settings: { crop: next } })
    close()
  }
  const keys = useRef({ apply, close })
  keys.current = { apply, close }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === 'Escape') { e.preventDefault(); keys.current.close() }
      else if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') { e.preventDefault(); keys.current.apply() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const scale = Math.max(0, Math.min(area.w / srcW, area.h / srcH))
  const W = srcW * scale, H = srcH * scale

  const down = (handle: CropHandle) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { handle, px: e.clientX, py: e.clientY, rect }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (d && W > 0) setRect(dragRect(d.rect, d.handle, (e.clientX - d.px) / W, (e.clientY - d.py) / H, lock))
  }
  const up = () => { drag.current = null }

  const pickRatio = (id: string) => {
    setRatioId(id)
    const v = RATIOS.find((r) => r.id === id)!.value
    if (v !== null) setRect((r) => ratioRect(v === 'original' ? 1 : (v * srcH) / srcW, r))
  }

  const mirrored: React.CSSProperties = { transform: `scale(${flipH ? -1 : 1}, ${flipV ? -1 : 1})` }

  return (
    <div className="crop-editor">
      <div className="crop-bar">
        <b>Crop</b>
        <div className="chips">{RATIOS.map((r) => <button key={r.id} className={`chip ${ratioId === r.id ? 'active' : ''}`} onClick={() => pickRatio(r.id)}>{r.label}</button>)}</div>
      </div>
      <div className="crop-area" ref={areaRef}>
        <div className="crop-frame" style={{ width: W, height: H }}>
          {media.kind === 'image'
            ? <img src={media.url} alt="" draggable={false} style={mirrored} />
            : <video ref={video} src={mediaSrc(media)} muted playsInline preload="auto" onLoadedMetadata={seekVideo} style={mirrored} />}
          <div className="crop-box" style={{ left: rect.x * W, top: rect.y * H, width: rect.w * W, height: rect.h * H }}
            onPointerDown={down('move')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <div className="crop-grid" />
            {HANDLES.map((h) => <span key={h} className={`crop-handle ${h}`} data-handle={h} onPointerDown={down(h)} />)}
          </div>
        </div>
      </div>
      <div className="transport">
        {media.kind === 'video' && <>
          <input type="range" aria-label="Frame" min={0} max={c.duration} step={0.01} value={time} onChange={(e) => setTime(+e.target.value)} style={{ maxWidth: 220 }} />
          <span className="tc mono">{fmtTime(c.start + time)}</span>
        </>}
        <span className="faint tc mono">{Math.round(rect.w * srcW)} × {Math.round(rect.h * srcH)}</span>
        <div className="grow" />
        <button className="btn ghost sm" onClick={() => { setRatioId('free'); setRect(FULL) }}>Reset</button>
        <button className="btn sm" onClick={close} title="Cancel (Esc)">Cancel</button>
        <button className="btn primary sm" onClick={apply} title="Apply (Enter)">Apply</button>
      </div>
    </div>
  )
}
