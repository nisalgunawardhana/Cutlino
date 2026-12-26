// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useMemo, useRef, useState } from 'react'
import { defaultGrade, type Clip, type ColorGrade, type Point } from '@shared/types'
import { monotoneCurve } from '@shared/grade'
import { clipEnd } from '@shared/timeline'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { Group, InfoTip, Slider, Select, Toggle, ToolCard } from './ui'
import { LookStage, LookTemplates } from './LookTemplates'
import { mainTrackId } from '@shared/magnet'
import { matchLookToReference } from '../lib/aiJobs'
import * as Ic from './icons'
import { HslPanel } from './HslPanel'
import { Scopes } from './Scopes'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }

/** The selected pictures; with none selected, the main video under the playhead — so the panel always has something to work on. */
function useTargets() {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const picture = (c: Clip | undefined): c is Clip => !!c && (c.type === 'video' || c.type === 'image')
  const selected = selection.map((id) => project.clips.find((c) => c.id === id)).filter((c): c is Clip => c?.type === 'video' || c?.type === 'image' || c?.type === 'adjustment')
  const under = useEditor((s) => {
    const main = mainTrackId(project)
    return project.clips.find((c) => c.trackId === main && picture(c) && s.playhead >= c.start && s.playhead < clipEnd(c))?.id
  })
  const fallback = project.clips.find((c) => c.id === under) ?? project.clips.find((c) => c.trackId === mainTrackId(project) && picture(c))
  const clips = selected.length ? selected : fallback ? [fallback] : []
  return { project, clips, ids: clips.map((c) => c.id) }
}

type Tab = 'templates' | 'adjust' | 'ai'

const TABS: [Tab, string][] = [['templates', 'Templates'], ['adjust', 'Basic edit'], ['ai', 'AI tools']]

export const ColorPanel: React.FC = () => {
  const { project, clips, ids } = useTargets()
  const compare = useEditor((s) => s.compare)
  const [tab, setTab] = useState<Tab>('templates')
  const [hover, setHover] = useState<string | null>(null)
  const [strength, setStrength] = useState(0.9)
  const d = useEditor((s) => s.dispatch)
  const g = clips[0]?.grade ?? defaultGrade()
  const set = (settings: Partial<ColorGrade>) => d({ action: 'adjust_color', target: ids, settings: { ...settings, preset: settings.preset ?? g.preset } })
  const all = project.clips.filter((c) => c.type === 'video' || c.type === 'image').map((c) => c.id)
  return (
    <>
      <div className="panel-head">
        <h2>Color &amp; light</h2>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm" title="Hold to see the original on the preview" onPointerDown={() => useEditor.setState({ compare: true })} onPointerUp={() => useEditor.setState({ compare: false })} onPointerLeave={() => compare && useEditor.setState({ compare: false })}>Compare</button>
          <button className="btn sm ghost" disabled={!ids.length} onClick={() => d({ action: 'reset_color', target: ids })}>Reset</button>
        </div>
      </div>
      <div className="tabs cap-tabs">{TABS.map(([t, label]) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}</button>)}</div>
      <div className="panel-body cap-panel">
        {clips.length > 0 && <div className="look-target">
          <span>Applies to <b>{clips.length === 1 ? clips[0].name : `${clips.length} clips`}</b></span>
          {all.length > clips.length && <button className="btn ghost sm" onClick={() => useEditor.getState().select(all)}>All {all.length} clips</button>}
        </div>}
        {tab === 'templates' && <>
          <LookStage clip={clips[0]} strength={strength} hover={hover} />
          <LookTemplates clip={clips[0]} ids={ids} strength={strength} onStrength={setStrength} onHover={setHover} />
        </>}
        {tab !== 'templates' && !clips.length && <div className="empty">Add a video or image to the timeline first.</div>}
        {tab === 'adjust' && clips.length > 0 && <>
          <Basic g={g} set={set} />
          <Group title="HSL (one colour)" changed={!!g.hsl && Object.values(g.hsl).some((v) => v && (v.h || v.s || v.l))} onReset={() => set({ hsl: {} })}><HslPanel g={g} set={set} /></Group>
          <ScopesGroup />
          <Group title="Curves" changed={Object.values(g.curves).some((c) => c.length)} onReset={() => set({ curves: defaultGrade().curves })}><Curves g={g} set={set} ids={ids} /></Group>
          <Group title="Colour wheels" changed={JSON.stringify(g.wheels) !== JSON.stringify(defaultGrade().wheels)} onReset={() => set({ wheels: defaultGrade().wheels })}><Wheels g={g} set={set} /></Group>
          <Group title="LUT (.cube)" changed={!!g.lut} onReset={() => set({ lut: null })}><Lut g={g} set={set} /></Group>
          <Group title="Subject & background"><Separation clips={clips} /></Group>
        </>}
        {tab === 'ai' && clips.length > 0 && <>
          <AutoEnhance clips={clips} />
          <MatchLook ids={ids} />
          <StudioQuality g={g} ids={ids} />
        </>}
      </div>
    </>
  )
}

// ───────────────── studio quality ─────────────────
const StudioQuality: React.FC<{ g: ColorGrade; ids: string[] }> = ({ g, ids }) => {
  const fxPreview = useEditor((s) => s.fxPreview)
  const d = useEditor((s) => s.dispatch)
  return (
    <ToolCard icon={<Ic.Sun size={15} />} title="Studio quality" info={<>
      <p><b>Studio Clean</b> brightens exposure, neutralises white balance, lifts shadows and adds light sharpening and noise reduction. Run Auto enhance too if footage is dim or has a colour cast.</p>
      <p>A grade can’t add real detail: focus, motion blur and resolution come from the original footage.</p>
    </>}>
      <button className="btn primary" disabled={!ids.length} onClick={() => d({ action: 'apply_preset', target: ids, preset: 'studio-clean' })}><Ic.Wand size={14} />Studio Clean</button>
      <Slider label="Noise reduction" value={g.denoise ?? 0} min={0} max={1} step={0.05} def={0} onChange={(v) => d({ action: 'adjust_color', target: ids, settings: { denoise: v, preset: g.preset } })} {...txn} />
      <Slider label="Sharpness" value={g.sharpness} min={0} max={1} step={0.02} def={0} onChange={(v) => d({ action: 'adjust_color', target: ids, settings: { sharpness: v, preset: g.preset } })} {...txn} />
      <div className="tool-option">
        <span className="label">Live preview</span>
        <InfoTip label="Live preview">The preview approximates noise reduction, sharpening, clarity and glow. Export uses full-quality filters; choose High quality for the cleanest file. Turn this off if playback stutters.</InfoTip>
        <Toggle on={fxPreview} onChange={(v) => useEditor.getState().setFxPreview(v)} />
      </div>
    </ToolCard>
  )
}

// ───────────────── match a reference look ─────────────────
const MatchLook: React.FC<{ ids: string[] }> = ({ ids }) => {
  const media = useEditor((s) => s.media)
  const refs = Object.values(media).filter((m) => m && (m.kind === 'image' || (m.kind === 'video' && !m.parentId)) && !m.parentId && m.folder !== 'Sound effects')
  const [ref, setRef] = useState('')
  const [strength, setStrength] = useState(0.75)
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState<string[] | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const upload = async (f: File) => {
    try {
      const res = await api.uploadMedia([f])
      if (res.errors.length) throw new Error(res.errors[0].error)
      useEditor.getState().upsertMedia(res.media); setRef(res.media[0].id)
    } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
  }
  const go = async () => {
    setBusy(true); setNotes(null)
    try {
      const s = useEditor.getState()
      s.beginTxn()
      try { for (const id of ids) { const r = await matchLookToReference(id, ref, strength); setNotes(r.notes) } } finally { s.endTxn() }
    } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
    setBusy(false)
  }
  return (
    <ToolCard icon={<Ic.Palette size={15} />} title="Match a look" info={<>
      <p>Pick a still or video with the look you want. Its exposure, white balance and contrast are matched to your clip with R/G/B curves, editable under Basic edit → Curves.</p>
      <p>Saturation, sharpening and vignette are kept. Works best with a similar scene. Lower strength keeps more of the original.</p>
    </>}>
      <div className="row" style={{ gap: 6 }}>
        <select className="select grow" aria-label="Reference" value={ref} onChange={(e) => setRef(e.target.value)}>
          <option value="">Choose a reference…</option>
          {refs.map((m) => m && <option key={m.id} value={m.id}>{m.kind === 'image' ? '🖼' : '🎞'} {m.name}</option>)}
        </select>
        <button className="btn icon" title="Upload a reference" aria-label="Upload a reference" onClick={() => file.current?.click()}><Ic.Upload size={14} /></button>
        <input ref={file} type="file" hidden accept="image/*,video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }} />
      </div>
      <Slider label="Strength" value={strength} min={0} max={1} step={0.05} def={0.75} onChange={setStrength} />
      <button className="btn primary" disabled={busy || !ref || !ids.length} onClick={go}>{busy ? 'Matching…' : 'Match look'}</button>
      {notes && <ul className="tool-notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    </ToolCard>
  )
}

// ───────────────── basic ─────────────────
const LivePreviewToggle: React.FC = () => {
  const on = useEditor((s) => s.fxPreview)
  return <Toggle label="Preview sharpening &amp; noise" on={on} onChange={(v) => useEditor.getState().setFxPreview(v)} />
}

type Key = 'exposure' | 'brightness' | 'contrast' | 'highlights' | 'shadows' | 'whites' | 'blacks' | 'temperature' | 'tint' | 'saturation' | 'vibrance' | 'hue' | 'gamma' | 'fade' | 'sharpness' | 'denoise' | 'clarity' | 'vignette' | 'glow'
type Row = [label: string, key: Key, min: number, max: number, step?: number, track?: string]
const BASIC: { title: string; open?: boolean; rows: Row[] }[] = [
  { title: 'Light', open: true, rows: [['Exposure', 'exposure', -3, 3, 0.05, 'linear-gradient(90deg,#111,#eee)'], ['Brightness', 'brightness', -1, 1], ['Contrast', 'contrast', -1, 1], ['Highlights', 'highlights', -1, 1], ['Shadows', 'shadows', -1, 1], ['Whites', 'whites', -1, 1], ['Blacks', 'blacks', -1, 1]] },
  { title: 'Colour', open: true, rows: [
    ['Temperature', 'temperature', -1, 1, 0.01, 'linear-gradient(90deg,#3b82f6,#9ca3af,#f59e0b)'], ['Tint', 'tint', -1, 1, 0.01, 'linear-gradient(90deg,#22c55e,#9ca3af,#d946ef)'],
    ['Saturation', 'saturation', -1, 1, 0.01, 'linear-gradient(90deg,#777,#ef4444)'], ['Vibrance', 'vibrance', -1, 1, 0.01, 'linear-gradient(90deg,#777,#38bdf8)'],
    ['Hue', 'hue', -180, 180, 1, 'linear-gradient(90deg,#f33,#ff3,#3f3,#3ff,#33f,#f3f,#f33)']] },
  { title: 'Detail & finish', rows: [['Gamma', 'gamma', 0.4, 2.5], ['Fade', 'fade', 0, 1], ['Sharpness', 'sharpness', 0, 1], ['Noise reduction', 'denoise', 0, 1], ['Clarity', 'clarity', 0, 1], ['Vignette', 'vignette', 0, 1], ['Glow', 'glow', 0, 1]] },
]

const Basic: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => {
  const neutral = defaultGrade()
  const value = (grade: ColorGrade, key: Key) => grade[key] ?? 0
  return (
    <>
      {BASIC.map(({ title, open, rows }) => (
        <Group key={title} title={title} open={open} changed={rows.some(([, k]) => value(g, k) !== value(neutral, k))} onReset={() => set(Object.fromEntries(rows.map(([, k]) => [k, value(neutral, k)])))}>
          {rows.map(([label, key, min, max, step = 0.01, track]) => <Slider key={key} label={label} value={value(g, key)} min={min} max={max} step={step} def={value(neutral, key)} track={track} onChange={(v) => set({ [key]: v })} {...txn} />)}
          {title === 'Detail & finish' && <LivePreviewToggle />}
        </Group>
      ))}
    </>
  )
}

// ───────────────── curves ─────────────────
const CH_COLOR = { master: '#e9eaf0', r: '#ff5a64', g: '#4cd964', b: '#4aa3ff' } as const
const Curves: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void; ids: string[] }> = ({ g, set, ids }) => {
  const [ch, setCh] = useState<'master' | 'r' | 'g' | 'b'>('master')
  const pts = g.curves[ch]
  const svg = useRef<SVGSVGElement>(null)
  const SIZE = 232, PAD = 8
  const toXY = (p: Point) => [PAD + p.x * (SIZE - 2 * PAD), SIZE - PAD - p.y * (SIZE - 2 * PAD)]
  const fromEvent = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left - PAD) / (r.width - 2 * PAD))), y: Math.min(1, Math.max(0, 1 - (e.clientY - r.top - PAD) / (r.height - 2 * PAD))) }
  }
  const save = (next: Point[]) => set({ curves: { ...g.curves, [ch]: next.sort((a, b) => a.x - b.x) } })
  const curve = useMemo(() => monotoneCurve(pts), [pts])
  const path = Array.from({ length: 65 }, (_, i) => { const x = i / 64; const [px, py] = toXY({ x, y: curve(x) }); return `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}` }).join(' ')

  const drag = (e: React.PointerEvent, idx: number) => {
    e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId)
    useEditor.getState().beginTxn()
    const move = (ev: PointerEvent) => {
      const p = fromEvent(ev)
      const cur = useEditor.getState().project!.clips.find((c) => c.id === ids[0])?.grade.curves[ch] ?? []
      const next = cur.map((q, i) => (i === idx ? p : q))
      useEditor.getState().dispatch({ action: 'adjust_color', target: ids, settings: { curves: { ...g.curves, [ch]: next } } }, { silent: true })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); useEditor.getState().endTxn() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  return (
    <>
      <div className="chips">{(['master', 'r', 'g', 'b'] as const).map((c) => <button key={c} className={`chip ${ch === c ? 'active' : ''}`} style={ch === c ? { borderColor: CH_COLOR[c], color: CH_COLOR[c] } : undefined} onClick={() => setCh(c)}>{c === 'master' ? 'RGB' : c.toUpperCase()}</button>)}</div>
      <svg ref={svg} className="curve-box" width={SIZE} height={SIZE} onDoubleClick={(e) => { const p = fromEvent(e); save([...pts, p]) }}>
        {[0.25, 0.5, 0.75].map((v) => <g key={v} stroke="#2a2d3a"><line x1={PAD + v * (SIZE - 2 * PAD)} x2={PAD + v * (SIZE - 2 * PAD)} y1={PAD} y2={SIZE - PAD} /><line y1={PAD + v * (SIZE - 2 * PAD)} y2={PAD + v * (SIZE - 2 * PAD)} x1={PAD} x2={SIZE - PAD} /></g>)}
        <line x1={PAD} y1={SIZE - PAD} x2={SIZE - PAD} y2={PAD} stroke="#3a3d4c" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={CH_COLOR[ch]} strokeWidth={2} />
        {pts.map((p, i) => { const [x, y] = toXY(p); return <circle key={i} cx={x} cy={y} r={6} fill={CH_COLOR[ch]} stroke="#0b0c10" strokeWidth={2} style={{ cursor: 'grab' }} onPointerDown={(e) => drag(e, i)} onDoubleClick={(e) => { e.stopPropagation(); save(pts.filter((_, k) => k !== i)) }} /> })}
      </svg>
      <div className="faint" style={{ fontSize: 11 }}>Double-click the graph to add a point, drag to shape, double-click a point to remove it.</div>
    </>
  )
}

// ───────────────── wheels ─────────────────
const Wheel: React.FC<{ label: string; value: { r: number; g: number; b: number }; onChange: (v: { r: number; g: number; b: number }) => void }> = ({ label, value, onChange }) => {
  const SIZE = 92
  const u = value.r, v = (value.g - value.b) / Math.sqrt(3)
  const px = SIZE / 2 + (u * SIZE) / 2 * 0.9, py = SIZE / 2 - (v * SIZE) / 2 * 0.9
  const ref = useRef<HTMLDivElement>(null)
  const apply = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    let x = ((e.clientX - r.left) / r.width - 0.5) * 2 / 0.9, y = -((e.clientY - r.top) / r.height - 0.5) * 2 / 0.9
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m }
    onChange({ r: x, g: -x / 2 + (1.5 * y) / Math.sqrt(3), b: -x / 2 - (1.5 * y) / Math.sqrt(3) })
  }
  const down = (e: React.PointerEvent) => {
    useEditor.getState().beginTxn(); apply(e)
    const mv = (ev: PointerEvent) => apply(ev)
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); useEditor.getState().endTxn() }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  return (
    <div className="col" style={{ alignItems: 'center', gap: 4 }}>
      <div ref={ref} onPointerDown={down} onDoubleClick={() => onChange({ r: 0, g: 0, b: 0 })} style={{ width: SIZE, height: SIZE, borderRadius: '50%', position: 'relative', cursor: 'crosshair', touchAction: 'none',
        background: 'radial-gradient(circle, rgba(128,128,128,1) 0%, rgba(128,128,128,0) 70%), conic-gradient(from 90deg, #ff4d4d, #ffd24d, #4dff6a, #4dffe9, #4d6aff, #ff4dd2, #ff4d4d)', boxShadow: '0 0 0 1px var(--line-2)' }}>
        <div style={{ position: 'absolute', left: px - 5, top: py - 5, width: 10, height: 10, borderRadius: '50%', border: '2px solid white', background: 'rgba(0,0,0,.4)', pointerEvents: 'none' }} />
      </div>
      <span className="label">{label}</span>
    </div>
  )
}
const Wheels: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => (
  <>
    <div className="wheel-grid">
      <Wheel label="Shadows (lift)" value={g.wheels.lift} onChange={(v) => set({ wheels: { ...g.wheels, lift: v } })} />
      <Wheel label="Midtones (gamma)" value={g.wheels.gamma} onChange={(v) => set({ wheels: { ...g.wheels, gamma: v } })} />
      <Wheel label="Highlights (gain)" value={g.wheels.gain} onChange={(v) => set({ wheels: { ...g.wheels, gain: v } })} />
    </div>
    <div className="faint" style={{ fontSize: 11 }}>Drag the puck toward a hue to tint that tonal range. Double-click a wheel to reset it.</div>
  </>
)

// ───────────────── LUT ─────────────────
const Lut: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => {
  const media = useEditor((s) => s.media)
  const luts = Object.values(media).filter((m) => m && m.kind === 'lut')
  const file = useRef<HTMLInputElement>(null)
  return (
    <>
      <Select value={g.lut?.mediaId ?? 'none'} options={[{ value: 'none', label: 'No LUT' }, ...luts.map((l) => ({ value: l!.id, label: l!.name }))]} onChange={(v) => set({ lut: v === 'none' ? null : { mediaId: v, strength: g.lut?.strength ?? 1 } })} />
      {g.lut && <Slider label="Strength" value={g.lut.strength} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ lut: { ...g.lut!, strength: v } })} {...txn} />}
      <button className="btn sm" onClick={() => file.current?.click()}><Ic.Upload size={13} />Import .cube LUT</button>
      <input ref={file} type="file" hidden accept=".cube" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''
        if (!f) return
        const res = await api.uploadMedia([f]).catch((er) => { useEditor.getState().toast('error', er.message); return null })
        if (!res) return
        res.errors.forEach((er) => useEditor.getState().toast('error', `${er.name}: ${er.error}`))
        if (res.media[0]) { useEditor.getState().upsertMedia(res.media); set({ lut: { mediaId: res.media[0].id, strength: 1 } }) }
      }} />
      {g.lut && <div className="faint" style={{ fontSize: 11 }}>LUTs are applied by FFmpeg (tetrahedral interpolation) in the exported video; the live preview does not render them.</div>}
    </>
  )
}

// ───────────────── AI auto enhance ─────────────────
export const AutoEnhance: React.FC<{ clips: Clip[] }> = ({ clips }) => {
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<string[] | null>(null)
  const run = async () => {
    const s = useEditor.getState()
    setBusy(true); setReport(null)
    try {
      for (const c of clips) {
        const { job } = await api.ai.enhance({ project: s.project!, clipId: c.id })
        await new Promise<void>((resolve) => s.trackJob(job, (j) => {
          if (j.status === 'done') {
            const res = j.result as { grade: Partial<ColorGrade>; notes: string[] }
            s.dispatch({ action: 'adjust_color', target: c.id, settings: { ...res.grade, preset: null } })
            setReport(res.notes)
          }
          resolve()
        }))
      }
    } catch (e) { s.toast('error', (e as Error).message) }
    setBusy(false)
  }
  return (
    <ToolCard icon={<Ic.Sparkle size={15} />} title="Auto enhance" info="Samples frames, measures exposure, white balance, contrast and saturation, then sets the normal grade sliders. Every value stays editable.">
      <button className="btn primary" disabled={busy || !clips.length} onClick={run}><Ic.Wand size={14} />{busy ? 'Analysing frames…' : 'Enhance'}</button>
      {report && <ul className="tool-notes">{report.map((r, i) => <li key={i}>{r}</li>)}</ul>}
    </ToolCard>
  )
}

// ───────────────── subject / background ─────────────────
const Separation: React.FC<{ clips: Clip[] }> = ({ clips }) => {
  const project = useEditor((s) => s.project)!
  const d = useEditor((s) => s.dispatch)
  const c = clips[0]
  // layers below the selected clip that overlap it in time → "background"
  const order = new Map(project.tracks.map((t, i) => [t.id, i]))
  const below = project.clips.filter((o) => o.id !== c.id && (o.type === 'video' || o.type === 'image' || o.type === 'background') && order.get(o.trackId)! < order.get(c.trackId)! && o.start < clipEnd(c) && clipEnd(o) > c.start)
  const bgIds = below.map((o) => o.id)
  return (
    <>
      {c.cutout ? <div className="badge ok" style={{ alignSelf: 'flex-start' }}>Subject isolated — edits above affect the subject only</div>
        : <div className="note warn">Run <b>AI Tools → Remove background</b> on this clip to light the subject and background separately.</div>}
      {bgIds.length > 0 ? (
        <>
          <div className="faint" style={{ fontSize: 11 }}>Background layer: {below.map((b) => b.name).join(', ')}</div>
          <Slider label="BG brightness" value={below[0].grade.exposure} min={-3} max={3} step={0.05} onChange={(v) => d({ action: 'adjust_color', target: bgIds, settings: { exposure: v } })} {...txn} />
          <Slider label="BG blur" value={below[0].blur} min={0} max={1} step={0.01} onChange={(v) => d({ action: 'set_blur', target: bgIds, blur: v })} {...txn} />
          <div className="row"><button className="btn sm" onClick={() => d({ action: 'apply_lighting', target: bgIds, preset: 'dim-background', intensity: 0.8 })}>Dim background</button>
            <button className="btn sm" onClick={() => d({ action: 'adjust_color', target: bgIds, settings: { temperature: 0.3, glow: 0.3 } })}>Warm glow</button>
            <button className="btn sm" onClick={() => d({ action: 'adjust_color', target: bgIds, settings: { temperature: -0.3, glow: 0.2 } })}>Cool glow</button></div>
        </>
      ) : <div className="faint" style={{ fontSize: 11 }}>No layer beneath this clip. Replace the background in AI Tools to get one you can light separately.</div>}
    </>
  )
}

/** The scopes render a frame on the server, so they only run while their section is open. */
const ScopesGroup: React.FC = () => {
  const [open, setOpen] = useState(false)
  return (
    <details className="cap-group" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Scopes</summary>
      {open && <Scopes />}
    </details>
  )
}
