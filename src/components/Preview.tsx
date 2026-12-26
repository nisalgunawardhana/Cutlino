// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Player, type PlayerRef } from '@remotion/player'
import { useEditor } from '../store/editor'
import { playerHandle } from '../store/player'
import { VirelloComposition } from '../composition/Composition'
import { projectDuration, fmtTime } from '@shared/timeline'
import { defaultGrade } from '@shared/types'
import * as Ic from './icons'
import { CropEditor } from './CropEditor'
import { PreviewHandles } from './PreviewHandles'
import { PositionMenu } from './PositionMenu'
import { CutStatus } from './CutStatus'
import { MEDIA_DRAG_TYPE } from './Timeline'
import { TEXT_DRAG_TYPE, addTextPreset } from './TextPanel'
import { CAPTION_DRAG_TYPE, applyCaptionPreset } from '../lib/captionStyle'

export const Preview: React.FC = () => {
  const realProject = useEditor((s) => s.project)!
  const ghost = useEditor((s) => s.ghost)
  const project = ghost ?? realProject
  const media = useEditor((s) => s.media)
  const playing = useEditor((s) => s.playing)
  const compare = useEditor((s) => s.compare)
  // the crop tool follows its clip: selecting another clip (or deleting this one) cancels it
  const cropClip = useEditor((s) => (s.cropId && s.selection.length === 1 && s.selection[0] === s.cropId ? s.project?.clips.find((c) => c.id === s.cropId) : undefined))
  const cropMedia = cropClip?.mediaId ? media[cropClip.mediaId] : undefined
  const cropStale = useEditor((s) => !!s.cropId) && !(cropClip && cropMedia)
  useEffect(() => { if (cropStale) useEditor.getState().closeCrop() }, [cropStale])
  const ref = useRef<PlayerRef>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 640, h: 360 })
  const { width: W, height: H, fps } = project.settings
  const total = projectDuration(project)
  const durationInFrames = Math.max(1, Math.round(Math.max(total, 1 / fps) * fps))

  useEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth - 28, h: el.clientHeight - 28 }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const p = ref.current
    if (!p) return
    playerHandle.current = p
    const st = useEditor.getState
    const onFrame = (e: { detail: { frame: number } }) => st().setPlayhead(e.detail.frame / fps)
    const onPlay = () => st().setPlaying(true)
    const onPause = () => st().setPlaying(false)
    const onEnded = () => st().setPlaying(false)
    p.addEventListener('frameupdate', onFrame as never)
    p.addEventListener('play', onPlay); p.addEventListener('pause', onPause); p.addEventListener('ended', onEnded)
    p.seekTo(Math.round(st().playhead * fps))
    return () => {
      p.removeEventListener('frameupdate', onFrame as never)
      p.removeEventListener('play', onPlay); p.removeEventListener('pause', onPause); p.removeEventListener('ended', onEnded)
      if (playerHandle.current === p) playerHandle.current = null
    }
  }, [fps])

  const scale = Math.max(0.05, Math.min(box.w / W, box.h / H))
  const inputProps = useMemo(() => {
    // "Compare" (hold) shows the selected clips without their grade
    if (!compare) return { project, media }
    const sel = new Set(useEditor.getState().selection)
    return { project: { ...project, clips: project.clips.map((c) => (!sel.size || sel.has(c.id) ? { ...c, grade: defaultGrade() } : c)) }, media }
  }, [project, media, compare])

  const canDrop = (e: React.DragEvent) => e.dataTransfer.types.includes(MEDIA_DRAG_TYPE) || e.dataTransfer.types.includes(TEXT_DRAG_TYPE) || e.dataTransfer.types.includes(CAPTION_DRAG_TYPE)
  const onDrop = (e: React.DragEvent) => {
    if (!canDrop(e)) return
    e.preventDefault()
    const f = stage.current!.querySelector('.preview-frame')!.getBoundingClientRect()
    const inFrame = (v: number) => Math.min(0.5, Math.max(-0.5, v))
    const pos = { x: inFrame((e.clientX - f.left) / f.width - 0.5), y: inFrame((e.clientY - f.top) / f.height - 0.5) }
    const preset = e.dataTransfer.getData(TEXT_DRAG_TYPE)
    const caption = e.dataTransfer.getData(CAPTION_DRAG_TYPE)
    if (caption) applyCaptionPreset(caption, pos)
    else if (preset) addTextPreset(preset, pos)
    else useEditor.getState().addAtPlayhead(e.dataTransfer.getData(MEDIA_DRAG_TYPE), undefined, pos)
  }

  return (
    <>
      <div className="preview-stage" ref={stage} onDragOver={(e) => { if (canDrop(e)) e.preventDefault() }} onDrop={onDrop}
        onPointerDown={(e) => { if (e.button === 0) useEditor.getState().select([]) }}>
        {ghost && <div className="badge warn" style={{ position: 'absolute', top: 18, left: 18, zIndex: 3 }}>Previewing proposed changes</div>}
        <div className="pv-status" onPointerDown={(e) => e.stopPropagation()}><CutStatus /></div>
        <div className="preview-frame" style={{ width: W * scale, height: H * scale }}>
          <Player
            ref={ref} component={VirelloComposition} inputProps={inputProps}
            durationInFrames={durationInFrames} compositionWidth={W} compositionHeight={H} fps={fps}
            style={{ width: W * scale, height: H * scale }} controls={false} clickToPlay={false} doubleClickToFullscreen
            acknowledgeRemotionLicense numberOfSharedAudioTags={8} initiallyMuted={false} errorFallback={({ error }) => <div className="note err" style={{ margin: 12 }}>Preview error: {error.message}</div>}
          />
          {!ghost && !compare && <PreviewHandles project={project} />}
        </div>
      </div>
      <Transport total={total} playing={playing} fps={fps} />
      {cropClip && cropMedia && <CropEditor key={cropClip.id} clip={cropClip} media={cropMedia} />}
    </>
  )
}

const Transport: React.FC<{ total: number; playing: boolean; fps: number }> = ({ total, playing, fps }) => {
  const playhead = useEditor((s) => s.playhead)
  const seek = useEditor((s) => s.seek)
  const toggle = useEditor((s) => s.togglePlay)
  return (
    <div className="transport">
      <button className="btn ghost icon" title="Go to start (Home)" onClick={() => seek(0)}><Ic.StepBack size={16} /></button>
      <button className="btn ghost icon" title="Previous frame (←)" onClick={() => seek(playhead - 1 / fps)}><span style={{ fontSize: 14 }}>‹</span></button>
      <button className="btn primary icon" title="Play / pause (Space)" onClick={toggle}>{playing ? <Ic.Pause size={15} /> : <Ic.Play size={15} />}</button>
      <button className="btn ghost icon" title="Next frame (→)" onClick={() => seek(playhead + 1 / fps)}><span style={{ fontSize: 14 }}>›</span></button>
      <button className="btn ghost icon" title="Go to end (End)" onClick={() => seek(total)}><Ic.StepFwd size={16} /></button>
      <span className="tc mono">{fmtTime(playhead, fps)}</span>
      <span className="faint tc">/ {fmtTime(total, fps)}</span>
      <div className="grow" />
      <PositionMenu />
      <button className="btn ghost sm" title="Crop clip (C)" onClick={() => useEditor.getState().openCrop()}><Ic.Crop size={14} />Crop</button>
      <button className="btn ghost sm" title="Fullscreen" onClick={() => playerHandle.current?.requestFullscreen()}>Fullscreen</button>
    </div>
  )
}
