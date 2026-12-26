// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Colour and lighting templates, each shown on a picture: your own frame, or a drawn sample. */
import React, { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { defaultGrade, type Clip, type ColorGrade, type MediaAsset } from '@shared/types'
import { COLOR_PRESETS, LIGHTING_PRESETS, type ColorPreset } from '@shared/presets'
import { mixGrade } from '@shared/commands'
import { gradeToPreview } from '@shared/grade'
import { clipEnd } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { SAMPLE_IMAGE } from '../lib/sampleImage'
import { Slider } from './ui'

type Kind = 'look' | 'light'
interface Template { key: string; kind: Kind; preset: ColorPreset }
const LOOKS: Template[] = COLOR_PRESETS.map((preset) => ({ key: `look-${preset.id}`, kind: 'look', preset }))
const LIGHTS: Template[] = LIGHTING_PRESETS.map((preset) => ({ key: `light-${preset.id}`, kind: 'light', preset }))
const ALL = [...LOOKS, ...LIGHTS]

const CATEGORIES: Record<string, string[]> = {
  Cinematic: ['cinematic-warm', 'cinematic-cool', 'teal-orange', 'film-look', 'drone-cinematic', 'matte-moody', 'moody-dark'],
  Clean: ['studio-clean', 'natural-skin', 'clean-corporate', 'podcast-studio', 'documentary', 'bright-airy', 'beauty-glow'],
  Social: ['bright-creator', 'tiktok-vivid', 'golden-vlog', 'travel-pop', 'food-delicious', 'hype-sports', 'gaming-rgb', 'soft-pastel'],
  Retro: ['vintage-film', 'vhs-retro', 'y2k-flash', 'noir-bw', 'sepia-memory', 'cyberpunk', 'neon-night', 'horror-desat'],
}

/** Exactly what clicking the template would give: looks start from neutral, lighting adds to the current grade. */
const graded = (t: Template, current: ColorGrade, strength: number) => mixGrade(t.kind === 'look' ? defaultGrade() : current, t.preset.grade, strength)

/** The frame of the clip under the playhead (else its middle), as a small picture. */
function useClipFrame(clip: Clip | undefined): string | null {
  const media = useEditor((s) => (clip?.mediaId ? s.media[clip.mediaId] : undefined)) as MediaAsset | undefined
  // whole seconds, and nothing while playing, so seeking stays cheap
  const at = useEditor((s) => {
    if (!clip) return 0
    const inside = s.playhead >= clip.start && s.playhead < clipEnd(clip)
    return Math.round(clip.in + (inside && !s.playing ? s.playhead - clip.start : clip.duration / 2) * clip.speed)
  })
  const [frame, setFrame] = useState<{ id: string; url: string } | null>(null)
  const src = media?.kind === 'video' ? media.proxyUrl ?? media.url : null
  useEffect(() => {
    if (!src || !media) return
    const v = document.createElement('video')
    v.muted = true; v.preload = 'auto'
    const draw = () => {
      if (!v.videoWidth) return
      const c = document.createElement('canvas')
      c.width = 384; c.height = Math.round((384 * v.videoHeight) / v.videoWidth)
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
      setFrame({ id: media.id, url: c.toDataURL('image/jpeg', 0.85) })
    }
    v.addEventListener('loadeddata', () => { v.currentTime = Math.min(at + 0.05, Math.max(0, v.duration - 0.1)) })
    v.addEventListener('seeked', draw)
    v.src = src
    return () => { v.removeEventListener('seeked', draw); v.removeAttribute('src'); v.load() }
  }, [src, at, media?.id])
  if (!media) return null
  if (media.kind === 'image') return media.url
  return frame?.id === media.id ? frame.url : media.thumbUrl
}

/** SVG filters matching the preview's colour maths (detail effects are left out: invisible at this size). */
const Filters: React.FC<{ grades: [string, ColorGrade][] }> = ({ grades }) => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
    {grades.map(([id, g]) => {
      const f = gradeToPreview(g)
      return (
        <filter key={id} id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feColorMatrix type="matrix" values={f.matrix ?? '1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0'} />
          <feComponentTransfer><feFuncR type="table" tableValues={f.tableR} /><feFuncG type="table" tableValues={f.tableG} /><feFuncB type="table" tableValues={f.tableB} /></feComponentTransfer>
        </filter>
      )
    })}
  </svg>
)

const Picture: React.FC<{ src: string; filter: string; grade: ColorGrade; style?: React.CSSProperties }> = ({ src, filter, grade, style }) => (
  <div className="look-pic" style={style}>
    <img src={src} alt="" draggable={false} style={{ filter: `url(#${filter})` }} />
    {grade.vignette > 0 && <i style={{ background: `radial-gradient(ellipse at center, transparent ${Math.round(62 - grade.vignette * 22)}%, rgba(0,0,0,${(0.25 + grade.vignette * 0.7).toFixed(2)}) 100%)` }} />}
  </div>
)

/** “My clip” or the sample picture — one choice, shared by the stage and the grid. */
const useChoice = create<{ sample: boolean }>(() => ({ sample: false }))
function useSampleChoice(clip: Clip | undefined) {
  const frame = useClipFrame(clip)
  const sample = useChoice((s) => s.sample) || !frame
  return { src: sample ? SAMPLE_IMAGE : frame!, sample, hasFrame: !!frame, choose: (v: boolean) => useChoice.setState({ sample: v }) }
}

/** Before / after of the current grade, or of the template under the pointer. Drag to move the divider. */
export const LookStage: React.FC<{ clip?: Clip; strength: number; hover: string | null }> = ({ clip, strength, hover }) => {
  const { src, sample, hasFrame, choose } = useSampleChoice(clip)
  const [split, setSplit] = useState(0.5)
  const current = clip?.grade ?? defaultGrade()
  const hovered = ALL.find((t) => t.key === hover)
  const after = hovered ? graded(hovered, current, strength) : current
  const label = hovered?.preset.label ?? COLOR_PRESETS.find((p) => p.id === current.preset)?.label ?? 'Current'
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    else if (!e.buttons) return
    const r = e.currentTarget.getBoundingClientRect()
    setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  return (
    <div className="look-stage">
      <Filters grades={[['look-before', defaultGrade()], ['look-after', after]]} />
      <div className="look-frame" onPointerDown={drag} onPointerMove={drag}>
        <Picture src={src} filter="look-after" grade={after} />
        <Picture src={src} filter="look-before" grade={defaultGrade()} style={{ clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }} />
        <div className="look-split" style={{ left: `${split * 100}%` }} />
        <span className="look-tag" style={{ left: 6 }}>Original</span>
        <span className="look-tag" style={{ right: 6 }}>{label}</span>
      </div>
      <div className="look-bar">
        <span className="faint" style={{ fontSize: 11 }}>Drag to compare</span>
        <div className="chips">
          <button className={`chip ${!sample ? 'active' : ''}`} disabled={!hasFrame} onClick={() => choose(false)}>My clip</button>
          <button className={`chip ${sample ? 'active' : ''}`} onClick={() => choose(true)}>Sample</button>
        </div>
      </div>
    </div>
  )
}

export const LookTemplates: React.FC<{ clip?: Clip; ids: string[]; strength: number; onStrength: (v: number) => void; onHover: (key: string | null) => void }> = ({ clip, ids, strength, onStrength, onHover }) => {
  const { src } = useSampleChoice(clip)
  const [cat, setCat] = useState('All')
  const current = clip?.grade ?? defaultGrade()
  const looks = cat === 'All' ? LOOKS : LOOKS.filter((t) => CATEGORIES[cat]?.includes(t.preset.id))
  const lights = cat === 'All' || cat === 'Lighting' ? LIGHTS : []
  const sections = [{ title: 'Looks', note: 'Replaces the colour grade', items: looks }, { title: 'Lighting', note: 'Adds on top of your grade', items: lights }].filter((s) => s.items.length)
  // lighting builds on the clip's grade; looks do not depend on it
  const grades = useMemo(() => new Map(ALL.map((t) => [t.key, graded(t, current, strength)])), [current, strength])
  const apply = (t: Template) => {
    const s = useEditor.getState()
    if (!ids.length) return s.toast('info', 'Add a video or image to the timeline first')
    s.dispatch({ action: t.kind === 'look' ? 'apply_preset' : 'apply_lighting', target: ids, preset: t.preset.id, intensity: strength })
  }
  return (
    <div className="col" style={{ gap: 10 }}>
      <Slider label="Strength" value={strength} min={0} max={1} step={0.05} def={0.9} onChange={onStrength} />
      <div className="chips">{['All', ...Object.keys(CATEGORIES), 'Lighting'].map((c) => <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      <Filters grades={sections.flatMap((s) => s.items.map((t): [string, ColorGrade] => [`thumb-${t.key}`, grades.get(t.key)!]))} />
      {sections.map((s) => (
        <div key={s.title} className="col" style={{ gap: 8 }}>
          <div className="look-head"><b>{s.title}</b><span>{s.note}</span></div>
          <div className="look-grid">
            {s.items.map((t) => (
              <button key={t.key} className={`look-card ${t.kind === 'look' && current.preset === t.preset.id ? 'active' : ''}`} title={t.preset.description} onClick={() => apply(t)}
                onPointerEnter={() => onHover(t.key)} onPointerLeave={() => onHover(null)} onFocus={() => onHover(t.key)} onBlur={() => onHover(null)}>
                <div className="look-thumb"><Picture src={src} filter={`thumb-${t.key}`} grade={grades.get(t.key)!} /></div>
                <b>{t.preset.label}</b>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="faint" style={{ fontSize: 11 }}>Point at a template to try it above, click to apply. Lighting adjusts tone and glow; it is not AI relighting.</div>
    </div>
  )
}
