import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Clip, MediaAsset, Project, Track } from '@shared/types'
import { clipEnd, findFreeStart, fmtTime, projectDuration, shiftReframe, snapTime } from '@shared/timeline'
import { moveTrack } from '@shared/stack'
import { insertIndex, mainTrackId, placeOnMain } from '@shared/magnet'
import { useEditor } from '../store/editor'
import * as Ic from './icons'

const HEAD_W = 148
const TRACK_H = 46
const MIN_CLIP_DUR = 0.1

import { retimeCue } from '@shared/captions'
import type { Cue } from '@shared/types'

export const MEDIA_DRAG_TYPE = 'application/x-virello-media'
const LAYER_DRAG_TYPE = 'application/x-virello-layer'

export const Timeline: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const media = useEditor((s) => s.media)
  const pps = useEditor((s) => s.pxPerSec)
  const selection = useEditor((s) => s.selection)
  const snapOn = useEditor((s) => s.snap)
  const magnet = useEditor((s) => s.magnet)
  const ripple = useEditor((s) => s.ripple)
  const selectedCue = useEditor((s) => s.selectedCue)
  const scrollRef = useRef<HTMLDivElement>(null)
  const laneRefs = useRef(new Map<string, HTMLElement>())
  const [snapX, setSnapX] = useState<number | null>(null)
  const [dropTrack, setDropTrack] = useState<string | null>(null)
  /** rubber-band selection box, in viewport pixels */
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  const total = projectDuration(project)
  const [viewW, setViewW] = useState(800)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const contentW = Math.max(viewW - HEAD_W, (total + 12) * pps)

  // top → bottom: video tracks (highest first), then audio tracks
  const rows = useMemo(() => {
    const v = project.tracks.filter((t) => t.kind === 'video').reverse()
    const a = project.tracks.filter((t) => t.kind === 'audio')
    return [...v, ...a]
  }, [project.tracks])

  const st = useEditor.getState
  const timeAtClientX = useCallback((clientX: number) => {
    const el = scrollRef.current!
    const r = el.getBoundingClientRect()
    return Math.max(0, (clientX - r.left - HEAD_W + el.scrollLeft) / pps)
  }, [pps])

  // ───────── zoom with ctrl/cmd + wheel ─────────
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      const t = timeAtClientX(e.clientX)
      const next = Math.max(8, Math.min(600, st().pxPerSec * Math.exp(-e.deltaY * 0.0025)))
      st().setZoom(next)
      requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        el.scrollLeft = t * next - (e.clientX - r.left - HEAD_W)
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [timeAtClientX, st])

  // ───────── ruler scrubbing ─────────
  const scrub = (e: React.PointerEvent) => {
    e.preventDefault()
    const wasPlaying = st().playing
    if (wasPlaying) st().togglePlay()
    const go = (ev: PointerEvent | React.PointerEvent) => st().seek(timeAtClientX(ev.clientX))
    go(e)
    const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', up)
  }

  // ───────── clip move ─────────
  const startMove = useCallback((e: React.PointerEvent, clip: Clip) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const s0 = st()
    const track = s0.project!.tracks.find((t) => t.id === clip.trackId)
    if (track?.locked) { s0.select([clip.id]); return }
    const modified = e.shiftKey || e.metaKey || e.ctrlKey
    if (e.metaKey || e.ctrlKey) {
      s0.select([clip.id], true)
      if (!st().selection.includes(clip.id)) return // toggled off: nothing to drag
    } else if (e.shiftKey) {
      // everything between the last selected clip and this one, on the same track
      const anchor = s0.project!.clips.find((c) => c.id === s0.selection[s0.selection.length - 1] && c.trackId === clip.trackId) ?? clip
      const lo = Math.min(anchor.start, clip.start), hi = Math.max(anchor.start, clip.start)
      const range = s0.project!.clips.filter((c) => c.trackId === clip.trackId && c.start >= lo && c.start <= hi).map((c) => c.id)
      s0.select([...new Set([...s0.selection, ...range])])
    } else if (!s0.selection.includes(clip.id)) s0.select([clip.id])
    const sel = new Set(st().selection.includes(clip.id) ? st().selection : [clip.id])
    const p0 = s0.project!
    for (const c of p0.clips) if (sel.has(c.id) && c.group) p0.clips.forEach((o) => o.group === c.group && sel.add(o.id))
    const origin = new Map(p0.clips.filter((c) => sel.has(c.id)).map((c) => [c.id, { start: c.start, trackId: c.trackId }]))
    const startX = e.clientX, startY = e.clientY
    let moved = false
    const primary = clip
    // on the magnetic track a drag reorders: `dropAt` is the slot the clip will take on release
    const main = mainTrackId(p0)
    const magnetic = s0.magnet && !!main && !p0.tracks.find((t) => t.id === main)?.locked && clip.type !== 'audio'
      && (origin.get(clip.id)!.trackId === main || origin.size === 1)
    /** the clips that change places: every selected one on the main track (or the one being dragged onto it) */
    const block = [...origin].filter(([id, o]) => id === clip.id || o.trackId === main).map(([id]) => id)
    let dropAt: number | null = null
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return
      if (!moved) { moved = true; st().beginTxn() }
      let delta = (ev.clientX - startX) / st().pxPerSec
      const base = origin.get(primary.id)!.start
      let snapped: number | null = null
      if (st().snap && !magnetic) {
        const thr = 8 / st().pxPerSec
        const ids = [...origin.keys()]
        const a = snapTime(p0, base + delta, thr, [st().playhead], ids)
        const b = snapTime(p0, base + delta + primary.duration, thr, [st().playhead], ids) - primary.duration
        const da = Math.abs(a - (base + delta)), db = Math.abs(b - (base + delta))
        if (da <= thr && da <= db && a !== base + delta) { delta = a - base; snapped = a }
        else if (db <= thr && b !== base + delta) { delta = b - base; snapped = b + primary.duration }
      }
      setSnapX(snapped)
      const minStart = Math.min(...[...origin.values()].map((o) => o.start))
      delta = Math.max(delta, -minStart)
      // vertical track change (single selection)
      let targetTrack: string | null = null
      if (origin.size === 1) {
        for (const [tid, el] of laneRefs.current) {
          const r = el.getBoundingClientRect()
          if (ev.clientY >= r.top && ev.clientY < r.bottom) targetTrack = tid
        }
        const tt = p0.tracks.find((t) => t.id === targetTrack)
        if (!tt || tt.locked || (tt.kind === 'audio') !== (primary.type === 'audio')) targetTrack = null
      }
      dropAt = null
      if (magnetic && (targetTrack ?? origin.get(primary.id)!.trackId) === main) {
        const t = timeAtClientX(ev.clientX)
        dropAt = insertIndex(p0, block, t)
        const others = p0.clips.filter((c) => c.trackId === main && !block.includes(c.id))
        setSnapX(others.filter((c) => c.start + c.duration / 2 < t).reduce((sum, c) => sum + c.duration, 0))
      }
      st().mutate((p) => ({
        ...p, clips: p.clips.map((c) => {
          const o = origin.get(c.id)
          if (!o) return c
          return { ...c, start: o.start + delta, trackId: c.id === primary.id && targetTrack ? targetTrack : o.trackId }
        }),
      }), { history: false })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp)
      setSnapX(null)
      if (moved) {
        // resolve overlap for single-clip moves
        if (dropAt !== null) {
          const index = dropAt
          // reorder from the positions before the drag, so captions and overlays travel with their clips
          st().mutate((p) => placeOnMain({ ...p, clips: p.clips.map((c) => ({ ...c, ...origin.get(c.id) })) }, block, index), { history: false })
        } else if (origin.size === 1) {
          st().mutate((p) => {
            const c = p.clips.find((x) => x.id === primary.id)!
            const free = findFreeStart(p, c.trackId, c.start, c.duration, [c.id])
            return free === c.start ? p : { ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, start: free } : x)) }
          }, { history: false })
        }
        st().endTxn()
      } else if (!modified) st().select([clip.id]) // a plain click narrows a multi-selection to this clip
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
  }, [st, timeAtClientX])

  // ───────── box select: drag across empty timeline space ─────────
  const startMarquee = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return
    e.preventDefault()
    const el = scrollRef.current!
    const keep = e.shiftKey || e.metaKey || e.ctrlKey ? st().selection : []
    st().select(keep)
    // the anchor is kept in content coordinates so the box stays put while the timeline scrolls
    const ax = e.clientX + el.scrollLeft, ay = e.clientY + el.scrollTop
    let px = e.clientX, py = e.clientY, active = false
    const update = () => {
      const x0 = ax - el.scrollLeft, y0 = ay - el.scrollTop
      if (!active && Math.hypot(px - x0, py - y0) < 4) return
      active = true
      const box = { left: Math.min(x0, px), right: Math.max(x0, px), top: Math.min(y0, py), bottom: Math.max(y0, py) }
      setMarquee({ x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top })
      const hit = [...el.querySelectorAll<HTMLElement>('.clip[data-id]')].filter((node) => {
        const r = node.getBoundingClientRect()
        return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top
      }).map((node) => node.dataset.id!)
      st().select([...new Set([...keep, ...hit])])
    }
    // dragging against either side scrolls, so a selection can be longer than the window
    const timer = window.setInterval(() => {
      const r = el.getBoundingClientRect()
      const step = px > r.right - 30 ? 18 : px < r.left + HEAD_W + 30 ? -18 : 0
      if (step && active) { el.scrollLeft += step; update() }
    }, 30)
    const onMove = (ev: PointerEvent) => { px = ev.clientX; py = ev.clientY; update() }
    const onUp = () => { window.clearInterval(timer); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); setMarquee(null) }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
  }

  // ───────── trim ─────────
  const startTrim = useCallback((e: React.PointerEvent, clip: Clip, edge: 'l' | 'r') => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault()
    const s0 = st()
    s0.select([clip.id])
    const p0 = s0.project!
    const m = clip.mediaId ? s0.media[clip.mediaId] : undefined
    const limited = m && m.duration > 0 && (clip.type === 'video' || clip.type === 'audio')
    // magnetic clips may be dragged out past 00:00 to bring trimmed footage back; they are re-packed on release
    const floor = s0.magnet && clip.trackId === mainTrackId(p0) ? -Infinity : 0
    const startX = e.clientX
    let moved = false
    const onMove = (ev: PointerEvent) => {
      if (!moved) { moved = true; st().beginTxn() }
      const thr = 8 / st().pxPerSec
      const dt0 = (ev.clientX - startX) / st().pxPerSec
      st().mutate((p) => ({
        ...p, clips: p.clips.map((c) => {
          if (c.id !== clip.id) return c
          const end0 = clip.start + clip.duration
          if (edge === 'l') {
            let ns = clip.start + dt0
            if (st().snap) ns = snapTime(p0, ns, thr, [st().playhead], [clip.id])
            ns = Math.min(ns, end0 - MIN_CLIP_DUR)
            const minStart = limited || clip.type === 'video' || clip.type === 'audio' ? clip.start - clip.in / clip.speed : 0
            ns = Math.max(clip.type === 'text' || clip.type === 'image' || clip.type === 'background' ? floor : Math.max(floor, minStart), ns)
            const isTimed = clip.type === 'video' || clip.type === 'audio'
            const nin = isTimed ? clip.in + (ns - clip.start) * clip.speed : clip.in
            return { ...c, start: ns, duration: end0 - ns, in: nin, reframe: clip.reframe && isTimed ? shiftReframe(clip.reframe, nin - clip.in) : clip.reframe }
          }
          let ne = end0 + dt0
          if (st().snap) ne = snapTime(p0, ne, thr, [st().playhead], [clip.id])
          let dur = Math.max(MIN_CLIP_DUR, ne - clip.start)
          if (limited) dur = Math.min(dur, (m!.duration - clip.in) / clip.speed)
          return { ...c, duration: dur }
        }),
      }), { history: false })
    }
    const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (moved) st().endTxn() }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
  }, [st])

  // ───────── media drop ─────────
  const onDrop = (e: React.DragEvent, track: Track) => {
    e.preventDefault(); setDropTrack(null)
    const id = e.dataTransfer.getData(MEDIA_DRAG_TYPE)
    if (!id) return
    const t = timeAtClientX(e.clientX)
    const insert = st().magnet && track.id === mainTrackId(st().project!) && !track.locked
    st().beginTxn()
    const before = new Set(st().project!.clips.map((c) => c.id))
    st().dispatch({ action: 'add_media_clip', mediaId: id, trackId: track.id, start: insert ? projectDuration(st().project!) : t, track: track.kind })
    const added = st().project!.clips.find((c) => !before.has(c.id))
    if (insert && added) st().mutate((p) => placeOnMain(p, added.id, insertIndex(p, added.id, t)))
    st().endTxn()
  }

  // ───────── follow playhead while playing ─────────
  useEffect(() => {
    return useEditor.subscribe((s, prev) => {
      if (!s.playing || s.playhead === prev.playhead) return
      const el = scrollRef.current
      if (!el) return
      const x = s.playhead * s.pxPerSec
      if (x > el.scrollLeft + el.clientWidth - HEAD_W - 60) el.scrollLeft = x - 80
      else if (x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 80)
    })
  }, [])

  const toggleTrack = (t: Track, key: 'muted' | 'hidden' | 'locked') =>
    st().mutate((p) => ({ ...p, tracks: p.tracks.map((x) => (x.id === t.id ? { ...x, [key]: !x[key] } : x)) }))

  const addTrack = (kind: 'video' | 'audio') =>
    st().mutate((p) => {
      const n = p.tracks.filter((t) => t.kind === kind).length + 1
      const t: Track = { id: `${kind[0]}${Date.now().toString(36)}`, kind, name: kind === 'video' ? `Video ${n}` : `Audio ${n}`, muted: false, hidden: false, locked: false }
      return { ...p, tracks: kind === 'video' ? [...p.tracks, t] : [t, ...p.tracks] }
    })

  const ticks = useRulerTicks(pps, contentW)

  return (
    <>
      <div className="tl-toolbar">
        <button className="btn sm" title="Split at playhead (S)" onClick={() => st().splitAtPlayhead()}><Ic.Scissors size={14} />Split</button>
        <button className="btn sm" title="Delete (Del)" disabled={!selection.length} onClick={() => st().dispatch({ action: 'delete', target: selection, ripple })}><Ic.Trash size={14} />Delete</button>
        <button className="btn sm" title="Duplicate (⌘D)" disabled={selection.length !== 1} onClick={() => st().dispatch({ action: 'duplicate', target: selection[0] })}><Ic.Copy size={14} />Duplicate</button>
        <button className="btn sm" title="Detach audio from selected video clip" disabled={selection.length !== 1 || project.clips.find((c) => c.id === selection[0])?.type !== 'video'} onClick={() => st().dispatch({ action: 'detach_audio', target: selection[0] })}><Ic.Music size={14} />Detach audio</button>
        <span className="faint" style={{ margin: '0 4px' }}>|</span>
        <button className={`btn sm ${snapOn ? 'active' : ''}`} title="Snapping" onClick={() => useEditor.setState({ snap: !snapOn })}><Ic.Magnet size={14} />Snap</button>
        <button className={`btn sm ${magnet ? 'active' : ''}`} title="Keep Video 1 clips attached: no gaps, starts at 00:00. Drag a clip to reorder." onClick={() => st().setMagnet(!magnet)}>Attach</button>
        <button className={`btn sm ${ripple ? 'active' : ''}`} title="Ripple delete: close the gap" onClick={() => useEditor.setState({ ripple: !ripple })}>Ripple</button>
        <div className="grow" />
        <button className="btn sm ghost" onClick={() => addTrack('video')}><Ic.Plus size={13} />Video track</button>
        <button className="btn sm ghost" onClick={() => addTrack('audio')}><Ic.Plus size={13} />Audio track</button>
        <span className="faint" style={{ margin: '0 4px' }}>|</span>
        <button className="btn ghost icon sm" onClick={() => st().setZoom(pps / 1.4)} title="Zoom out (−)">−</button>
        <input type="range" min={Math.log(8)} max={Math.log(600)} step={0.01} value={Math.log(pps)} onChange={(e) => st().setZoom(Math.exp(+e.target.value))} style={{ width: 100 }} />
        <button className="btn ghost icon sm" onClick={() => st().setZoom(pps * 1.4)} title="Zoom in (+)">+</button>
        <button className="btn ghost sm" onClick={() => st().setZoom(Math.max(8, (viewW - HEAD_W - 40) / Math.max(1, total)))} title="Fit timeline">Fit</button>
      </div>
      <div className="tl-scroll" ref={scrollRef} style={{ flex: 1 }}>
        <div style={{ width: HEAD_W + contentW, position: 'relative', minHeight: '100%' }} onPointerDown={startMarquee}>
          {marquee && <div className="marquee" style={{ position: 'fixed', left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
          {/* ruler */}
          <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 8 }}>
            <div className="track-head ruler-pad" style={{ position: 'sticky', left: 0, width: HEAD_W, flex: 'none', zIndex: 9, background: 'var(--bg-1)', borderRight: '1px solid var(--line)' }}>
              <span className="faint" style={{ fontSize: 10 }}>{project.settings.fps} fps</span>
            </div>
            <div className="tl-ruler" style={{ width: contentW, position: 'relative', top: 0 }} onPointerDown={scrub}>
              {ticks.map((t) => (<React.Fragment key={t.x}><div className={`tick ${t.major ? 'major' : ''}`} style={{ left: t.x }} />{t.label && <div className="lbl" style={{ left: t.x }}>{t.label}</div>}</React.Fragment>))}
            </div>
          </div>
          {rows.map((t) => (
            <div key={t.id} style={{ display: 'flex' }}>
              <div className="track-head" onDragOver={(e) => { if (t.kind === 'video' && e.dataTransfer.types.includes(LAYER_DRAG_TYPE)) { e.preventDefault(); e.currentTarget.classList.add('layer-over') } }}
                onDragLeave={(e) => e.currentTarget.classList.remove('layer-over')}
                onDrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('layer-over'); const id = e.dataTransfer.getData(LAYER_DRAG_TYPE); if (id) st().mutate((p) => moveTrack(p, id, t.id)) }}
                style={{ position: 'sticky', left: 0, width: HEAD_W, flex: 'none', zIndex: 5, background: 'var(--bg-1)', borderRight: '1px solid var(--line)' }}>
                <span className={`nm ${t.kind === 'video' ? 'grab' : ''}`} title={t.kind === 'video' ? `${t.name} — drag up or down to change which layer is on top` : t.name}
                  draggable={t.kind === 'video'} onDragStart={(e) => { e.dataTransfer.setData(LAYER_DRAG_TYPE, t.id); e.dataTransfer.effectAllowed = 'move' }}>{t.kind === 'video' ? '⠿ ' : ''}{t.name}</span>
                <button className={`tbtn ${t.muted ? 'on' : ''}`} title={t.kind === 'audio' ? 'Mute track' : 'Mute track audio'} onClick={() => toggleTrack(t, 'muted')}>{t.muted ? <Ic.VolumeOff size={13} /> : <Ic.Volume size={13} />}</button>
                {t.kind === 'video' && <button className={`tbtn ${t.hidden ? 'on' : ''}`} title="Show / hide track" onClick={() => toggleTrack(t, 'hidden')}>{t.hidden ? <Ic.EyeOff size={13} /> : <Ic.Eye size={13} />}</button>}
                <button className={`tbtn ${t.locked ? 'on' : ''}`} title="Lock track" onClick={() => toggleTrack(t, 'locked')}><Ic.Lock size={13} /></button>
              </div>
              <div
                className={`track-lane ${t.locked ? 'locked' : ''} ${dropTrack === t.id ? 'drop-over' : ''}`}
                style={{ width: contentW, ['--grid' as string]: `${pps}px` }}
                ref={(el) => { if (el) laneRefs.current.set(t.id, el); else laneRefs.current.delete(t.id) }}
                onPointerDown={startMarquee}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(MEDIA_DRAG_TYPE)) { e.preventDefault(); setDropTrack(t.id) } }}
                onDragLeave={() => setDropTrack(null)}
                onDrop={(e) => onDrop(e, t)}
              >
                {project.clips.filter((c) => c.trackId === t.id).map((c) => (
                  <ClipView key={c.id} clip={c} media={c.mediaId ? media[c.mediaId] : undefined} pps={pps} selected={selection.includes(c.id)} onMove={startMove} onTrim={startTrim} />
                ))}
              </div>
            </div>
          ))}
          {project.captions && project.captions.cues.length > 0 && (
            <div style={{ display: 'flex' }}>
              <div className="track-head" style={{ position: 'sticky', left: 0, width: HEAD_W, flex: 'none', zIndex: 5, background: 'var(--bg-1)', borderRight: '1px solid var(--line)', height: 30 }}>
                <span className="nm">Captions</span>
                <button className={`tbtn ${project.captions.visible ? '' : 'on'}`} title="Show / hide captions" onClick={() => st().mutate((p) => ({ ...p, captions: p.captions && { ...p.captions, visible: !p.captions.visible } }))}>{project.captions.visible ? <Ic.Eye size={13} /> : <Ic.EyeOff size={13} />}</button>
              </div>
              <div className="cue-lane" style={{ width: contentW }}>
                {project.captions.cues.map((q) => (
                  <div key={q.id} className={`cue ${selectedCue === q.id ? 'selected' : ''}`} style={{ left: q.start * pps, width: Math.max(4, (q.end - q.start) * pps) }}
                    onPointerDown={(e) => startCueDrag(e, q, pps)} title={`${q.text}\nDrag to move · drag an edge to trim`}><i className="edge l" data-edge="l" />{q.text}<i className="edge r" data-edge="r" /></div>
                ))}
              </div>
            </div>
          )}
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: HEAD_W, width: contentW, pointerEvents: 'none' }}>
            <Playhead pps={pps} />
            {snapX !== null && <div className="snapline" style={{ left: snapX * pps }} />}
          </div>
          {!project.clips.length && (
            <div style={{ position: 'absolute', left: HEAD_W + 24, top: 60, color: 'var(--text-3)', pointerEvents: 'none' }}>Drag media here, or double-click a media item to add it at the playhead.</div>
          )}
        </div>
      </div>
    </>
  )
}

/** Drag a caption to move it, or an edge to change when it starts or ends. It stops at its neighbours. */
function startCueDrag(e: React.PointerEvent, q: Cue, pps: number) {
  e.stopPropagation()
  if (e.button !== 0) return
  const s = useEditor.getState()
  useEditor.setState({ selectedCue: q.id, workspace: 'captions' })
  s.seek(q.start)
  const edge = (e.target as HTMLElement).dataset.edge
  const others = s.project!.captions!.cues.filter((c) => c.id !== q.id)
  const min = Math.max(0, ...others.filter((c) => c.start < q.start).map((c) => c.end))
  const max = Math.min(Infinity, ...others.filter((c) => c.start >= q.start).map((c) => c.start))
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const x0 = e.clientX
  let moved = false
  const onMove = (ev: PointerEvent) => {
    if (!moved && Math.abs(ev.clientX - x0) < 3) return
    if (!moved) { moved = true; s.beginTxn() }
    const d = (ev.clientX - x0) / pps
    let start = q.start, end = q.end
    if (edge === 'l') start = clamp(q.start + d, min, q.end - 0.1)
    else if (edge === 'r') end = clamp(q.end + d, q.start + 0.1, max)
    else { const len = q.end - q.start; start = clamp(q.start + d, min, Math.max(min, max - len)); end = start + len }
    s.mutate((p) => (p.captions ? { ...p, captions: { ...p.captions, cues: p.captions.cues.map((c) => (c.id === q.id ? retimeCue(q, start, end) : c)) } } : p), { history: false })
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp)
    if (moved) s.endTxn()
  }
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp)
}

const Playhead: React.FC<{ pps: number }> = ({ pps }) => {
  const t = useEditor((s) => s.playhead)
  return <div className="playhead" style={{ left: t * pps }} />
}

function useRulerTicks(pps: number, width: number) {
  return useMemo(() => {
    const steps = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
    const major = steps.find((s) => s * pps >= 90) ?? 600
    const minor = major / 5
    const out: { x: number; major: boolean; label?: string }[] = []
    const n = Math.ceil(width / pps / minor)
    for (let i = 0; i <= n && i < 4000; i++) {
      const t = i * minor
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6
      out.push({ x: Math.round(t * pps), major: isMajor, label: isMajor ? fmtShort(t) : undefined })
    }
    return out
  }, [pps, width])
}
const fmtShort = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return m ? `${m}:${String(Math.floor(s)).padStart(2, '0')}` : `${Number(s.toFixed(2))}s` }

// ───────────────────────── clip block ─────────────────────────
interface ClipViewProps { clip: Clip; media?: MediaAsset; pps: number; selected: boolean; onMove: (e: React.PointerEvent, c: Clip) => void; onTrim: (e: React.PointerEvent, c: Clip, edge: 'l' | 'r') => void }
const ClipView = memo(function ClipView({ clip: c, media, pps, selected, onMove, onTrim }: ClipViewProps) {
  const width = Math.max(4, c.duration * pps)
  let bg: React.CSSProperties = {}
  if (c.type === 'audio' && media?.waveformUrl) {
    const mediaW = (media.duration / c.speed) * pps
    bg = { backgroundImage: `url(${media.waveformUrl})`, backgroundSize: `${mediaW}px 100%`, backgroundPosition: `${-(c.in / c.speed) * pps}px center` }
  } else if ((c.type === 'video' || c.type === 'image') && media?.thumbUrl) {
    const aspect = media.width && media.height ? media.width / media.height : 16 / 9
    const th = TRACK_H - 8
    bg = { backgroundImage: `url(${media.thumbUrl})`, backgroundSize: `${Math.round(th * aspect)}px 100%` }
  }
  const fx: string[] = []
  if (c.grade.preset || hasGrade(c)) fx.push('Color')
  if (c.cutout) fx.push('Cutout')
  if (c.reframe) fx.push('Reframe')
  if (c.speed !== 1) fx.push(`${Number(c.speed.toFixed(2))}×`)
  if (c.blur > 0) fx.push('Blur')
  return (
    <div data-id={c.id} className={`clip ${c.type} ${selected ? 'selected' : ''}`} style={{ left: c.start * pps, width }} onPointerDown={(e) => onMove(e, c)} title={`${c.name}\n${fmtTime(c.start)} → ${fmtTime(clipEnd(c))}`}>
      <div className="cl-bg" style={bg} />
      <div className="handle l" onPointerDown={(e) => onTrim(e, c, 'l')} />
      <div className="cl-name">{c.type === 'text' ? `T  ${c.text?.content ?? ''}` : c.name}</div>
      {c.transitionIn && <div className="tr-badge" style={{ left: 0, width: Math.min(width / 2, c.transitionIn.duration * pps) }} />}
      {c.transitionOut && <div className="tr-badge" style={{ right: 0, width: Math.min(width / 2, c.transitionOut.duration * pps), transform: 'scaleX(-1)' }} />}
      {width > 70 && fx.length > 0 && <div className="fx">{fx.map((f) => <span key={f}>{f}</span>)}</div>}
      <div className="handle r" onPointerDown={(e) => onTrim(e, c, 'r')} />
    </div>
  )
})

function hasGrade(c: Clip) {
  const g = c.grade
  return g.exposure || g.brightness || g.contrast || g.saturation || g.vibrance || g.temperature || g.tint || g.highlights || g.shadows || g.whites || g.blacks || g.gamma !== 1 || g.fade || g.hue || g.sharpness || g.clarity || g.vignette || g.glow || g.lut || g.curves.master.length || g.curves.r.length || g.curves.g.length || g.curves.b.length
}

export type { Project }
