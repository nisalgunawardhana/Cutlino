// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useRef } from 'react'
import { parseSubtitles } from '@shared/captions'
import { defaultCaptionStyle } from '@shared/presets'
import type { CaptionTrack } from '@shared/types'
import { useEditor } from '../store/editor'
import * as Ic from './icons'
import { ToolCard } from './ui'

/** Several tracks can show at once; the editing tools below always work on the active one. */
export const CaptionTracks: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const file = useRef<HTMLInputElement>(null)
  const active = project.captions
  const extra = project.extraCaptions ?? []
  if (!active) return null
  const mutate = useEditor.getState().mutate
  const add = (track: CaptionTrack) => mutate((p) => ({ ...p, extraCaptions: [...(p.extraCaptions ?? []), track] }))
  const above = () => Math.max(0.12, active.style.positionY - 0.12 * (extra.length + 1))
  const name = (t: CaptionTrack) => `${t.language || 'captions'} · ${t.cues.length} lines`
  const swap = (i: number) => mutate((p) => ({ ...p, captions: p.extraCaptions![i], extraCaptions: p.extraCaptions!.map((t, k) => (k === i ? p.captions! : t)) }))
  return (
    <ToolCard icon={<Ic.Layers size={15} />} title="Caption tracks" badge={<span className="badge">{extra.length + 1}</span>} info="Several tracks can show at once, up to six. The caption tools always work on the track marked editing. Duplicate a track to translate it or style it differently.">
      <div className="row" style={{ justifyContent: 'space-between' }}><span>{name(active)}</span><span className="badge ok">editing</span></div>
      {extra.map((t, i) => (
        <div key={i} className="row" style={{ justifyContent: 'space-between' }}>
          <span>{name(t)}</span>
          <span className="row" style={{ gap: 4 }}>
            <button className="btn ghost sm" onClick={() => swap(i)}>Edit</button>
            <button className="btn ghost sm" onClick={() => mutate((p) => ({ ...p, extraCaptions: p.extraCaptions!.map((x, k) => (k === i ? { ...x, visible: !x.visible } : x)) }))}>{t.visible ? 'Hide' : 'Show'}</button>
            <button className="btn ghost sm danger" onClick={() => mutate((p) => ({ ...p, extraCaptions: p.extraCaptions!.filter((_, k) => k !== i) }))}>✕</button>
          </span>
        </div>
      ))}
      <div className="tool-actions">
        <button className="btn sm" disabled={extra.length >= 5} onClick={() => add({ ...structuredClone(active), style: { ...active.style, positionY: above(), behind: undefined } })}>Duplicate</button>
        <button className="btn sm" disabled={extra.length >= 5} onClick={() => file.current!.click()}>Import .srt / .vtt</button>
      </div>
      <input ref={file} type="file" accept=".srt,.vtt" hidden onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        const cues = parseSubtitles(await f.text())
        if (!cues.length) return useEditor.getState().toast('error', 'No captions found in that file')
        add({ language: f.name.replace(/\.(srt|vtt)$/i, '').slice(0, 20), provider: 'import', cues, visible: true, wordTiming: 'phrase', style: { ...defaultCaptionStyle(), positionY: above() } })
      }} />
    </ToolCard>
  )
}
