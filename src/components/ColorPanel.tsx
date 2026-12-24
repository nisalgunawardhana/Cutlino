import React, { useMemo, useRef, useState } from 'react'
import { defaultGrade, type Clip, type ColorGrade, type Point } from '@shared/types'
import { COLOR_PRESETS, LIGHTING_PRESETS } from '@shared/presets'
import { monotoneCurve } from '@shared/grade'
import { clipEnd } from '@shared/timeline'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { Section, Slider, Select, Toggle } from './ui'
import { matchLookToReference } from '../lib/aiJobs'
import * as Ic from './icons'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }

function useTargets() {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const clips = selection.map((id) => project.clips.find((c) => c.id === id)).filter((c): c is Clip => !!c && (c.type === 'video' || c.type === 'image'))
  return { project, clips, ids: clips.map((c) => c.id) }
}

export const ColorPanel: React.FC<{ mode: 'color' | 'light' }> = ({ mode }) => {
  const { project, clips, ids } = useTargets()
  const compare = useEditor((s) => s.compare)
  const [tab, setTab] = useState<'basic' | 'curves' | 'wheels' | 'presets'>('presets')
  const d = useEditor((s) => s.dispatch)
  const g = clips[0]?.grade ?? defaultGrade()
  const set = (settings: Partial<ColorGrade>) => d({ action: 'adjust_color', target: ids, settings: { ...settings, preset: settings.preset ?? g.preset } })
  const allVideo = project.clips.filter((c) => c.type === 'video' || c.type === 'image').map((c) => c.id)

  return (
    <>
      <div className="panel-head">
        <h2>{mode === 'color' ? 'Color grading' : 'Lighting studio'}</h2>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm" title="Hold to see the original" onPointerDown={() => useEditor.setState({ compare: true })} onPointerUp={() => useEditor.setState({ compare: false })} onPointerLeave={() => compare && useEditor.setState({ compare: false })}>Compare</button>
          <button className="btn sm ghost" disabled={!ids.length} onClick={() => d({ action: 'reset_color', target: ids })}>Reset</button>
        </div>
      </div>
      {mode === 'color' && <div className="tabs">{(['presets', 'basic', 'curves', 'wheels'] as const).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>}
      <div className="panel-body">
        {clips.length === 0 ? (
          <div className="col">
            <div className="empty">Select a video or image clip on the timeline to grade it.</div>
            {allVideo.length > 0 && <button className="btn" onClick={() => useEditor.getState().select(allVideo)}>Select all video clips</button>}
          </div>
        ) : (
          <>
            <div className="faint" style={{ marginBottom: 10 }}>Editing {clips.length === 1 ? <b style={{ color: 'var(--text)' }}>{clips[0].name}</b> : `${clips.length} clips`}{clips.length > 1 && ' (showing first clip’s values)'}</div>
            {mode === 'color' ? (
              <>
                {tab === 'presets' && <Presets g={g} ids={ids} set={set} />}
                {tab === 'basic' && <Basic g={g} set={set} />}
                {tab === 'curves' && <Curves g={g} set={set} />}
                {tab === 'wheels' && <Wheels g={g} set={set} />}
                {tab === 'presets' && <AutoEnhance clips={clips} />}
                <Section title="LUT (.cube)"><Lut g={g} set={set} /></Section>
              </>
            ) : <Lighting clips={clips} g={g} set={set} />}
          </>
        )}
      </div>
    </>
  )
}

// ───────────────── presets ─────────────────
const Presets: React.FC<{ g: ColorGrade; ids: string[]; set: (s: Partial<ColorGrade>) => void }> = ({ g, ids }) => {
  const d = useEditor((s) => s.dispatch)
  return (
    <>
    <StudioQuality g={g} ids={ids} />
    <MatchLook ids={ids} />
    <Section title="Looks">
      <div className="preset-grid">
        {COLOR_PRESETS.map((p) => (
          <button key={p.id} className={`preset ${g.preset === p.id ? 'active' : ''}`} onClick={() => d({ action: 'apply_preset', target: ids, preset: p.id })}><b>{p.label}</b><span>{p.description}</span></button>
        ))}
      </div>
      <div className="faint" style={{ fontSize: 11 }}>Presets set real grade parameters (matrix, tone curves, vignette) — refine them in Basic / Curves / Wheels.</div>
    </Section>
    </>
  )
}

// ───────────────── studio quality ─────────────────
const StudioQuality: React.FC<{ g: ColorGrade; ids: string[] }> = ({ g, ids }) => {
  const fxPreview = useEditor((s) => s.fxPreview)
  const d = useEditor((s) => s.dispatch)
  const setW = useEditor((s) => s.setWorkspace)
  return (
    <Section title="Studio quality">
      <button className="btn primary" disabled={!ids.length} onClick={() => d({ action: 'apply_preset', target: ids, preset: 'studio-clean' })}><Ic.Wand size={14} />Studio Clean (one click)</button>
      <div className="faint" style={{ fontSize: 11 }}>Brighter exposure, neutral white balance, lifted shadows, light sharpening and noise reduction. Combine with <b>Auto enhance</b> below for footage that is dim or has a colour cast.</div>
      <Slider label="Noise reduction" value={g.denoise ?? 0} min={0} max={1} step={0.05} def={0} onChange={(v) => d({ action: 'adjust_color', target: ids, settings: { denoise: v, preset: g.preset } })} {...txn} />
      <Slider label="Sharpness" value={g.sharpness} min={0} max={1} step={0.02} def={0} onChange={(v) => d({ action: 'adjust_color', target: ids, settings: { sharpness: v, preset: g.preset } })} {...txn} />
      <Toggle label="Live preview of noise reduction &amp; sharpening" on={fxPreview} onChange={(v) => useEditor.getState().setFxPreview(v)} />
      <div className="faint" style={{ fontSize: 11 }}>The preview <b>approximates</b> noise reduction (a light smoothing), sharpening, clarity and glow so you can judge the amount; the exported video uses FFmpeg's full-quality versions (hqdn3d, unsharp). Switch the preview off if playback stutters. For the cleanest file choose <b>High</b> quality in <a href="#" onClick={(e) => { e.preventDefault(); setW('export') }} style={{ color: 'var(--accent-2)' }}>Export</a>. A grade can’t add real detail: focus, motion blur and camera resolution come from the original footage.</div>
    </Section>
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
    <Section title="Match a reference look">
      <div className="faint" style={{ fontSize: 11 }}>Pick a still (or video) with the look you want — e.g. a frame from a video you like. Virello compares its exposure, white balance and contrast with your clip and builds matching R/G/B curves.</div>
      <div className="row" style={{ gap: 6 }}>
        <select className="select grow" value={ref} onChange={(e) => setRef(e.target.value)} style={{ height: 28 }}>
          <option value="">Choose a reference…</option>
          {refs.map((m) => m && <option key={m.id} value={m.id}>{m.kind === 'image' ? '🖼' : '🎞'} {m.name}</option>)}
        </select>
        <button className="btn sm" onClick={() => file.current?.click()}>Upload…</button>
        <input ref={file} type="file" hidden accept="image/*,video/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }} />
      </div>
      <Slider label="Strength" value={strength} min={0} max={1} step={0.05} def={0.75} onChange={setStrength} />
      <button className="btn primary" disabled={busy || !ref || !ids.length} onClick={go}>{busy ? 'Matching…' : 'Match look to selected clip'}</button>
      {!ids.length && <div className="faint" style={{ fontSize: 11 }}>Select a video clip on the timeline first.</div>}
      {notes && <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: 'var(--text-2)' }}>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      <div className="faint" style={{ fontSize: 11 }}>Replaces exposure / white-balance / tone settings with the matched curves (editable under Curves); saturation, sharpening and vignette are kept. Works best when the reference shows a similar scene (same person or room). Strength below 100% keeps some of your original look.</div>
    </Section>
  )
}

// ───────────────── basic ─────────────────
const Basic: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => {
  const S = (label: string, key: keyof ColorGrade, min: number, max: number, def = 0, step = 0.01) => (
    <Slider key={key} label={label} value={(g[key] as number | undefined) ?? 0} min={min} max={max} step={step} def={def} onChange={(v) => set({ [key]: v } as Partial<ColorGrade>)} {...txn} />
  )
  return (
    <>
      <Section title="Light">{S('Exposure', 'exposure', -3, 3, 0, 0.05)}{S('Brightness', 'brightness', -1, 1)}{S('Contrast', 'contrast', -1, 1)}{S('Highlights', 'highlights', -1, 1)}{S('Shadows', 'shadows', -1, 1)}{S('Whites', 'whites', -1, 1)}{S('Blacks', 'blacks', -1, 1)}</Section>
      <Section title="Color">{S('Temperature', 'temperature', -1, 1)}{S('Tint', 'tint', -1, 1)}{S('Saturation', 'saturation', -1, 1)}{S('Vibrance', 'vibrance', -1, 1)}{S('Hue', 'hue', -180, 180, 0, 1)}</Section>
      <Section title="Detail & finish">{S('Gamma', 'gamma', 0.4, 2.5, 1)}{S('Fade', 'fade', 0, 1)}{S('Sharpness', 'sharpness', 0, 1)}{S('Noise reduction', 'denoise', 0, 1)}{S('Clarity', 'clarity', 0, 1)}{S('Vignette', 'vignette', 0, 1)}{S('Glow', 'glow', 0, 1)}
        <div className="faint" style={{ fontSize: 11 }}>Clarity, glow and noise reduction are applied on export (preview shows the rest).</div></Section>
    </>
  )
}

// ───────────────── curves ─────────────────
const CH_COLOR = { master: '#e9eaf0', r: '#ff5a64', g: '#4cd964', b: '#4aa3ff' } as const
const Curves: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => {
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
      const cur = useEditor.getState().project!.clips.find((c) => c.id === useEditor.getState().selection[0])?.grade.curves[ch] ?? []
      const next = cur.map((q, i) => (i === idx ? p : q))
      useEditor.getState().dispatch({ action: 'adjust_color', target: useEditor.getState().selection, settings: { curves: { ...g.curves, [ch]: next } } }, { silent: true })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); useEditor.getState().endTxn() }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  return (
    <Section title="RGB curves" actions={<button className="btn sm ghost" onClick={() => set({ curves: { ...g.curves, [ch]: [] } })}>Reset {ch}</button>}>
      <div className="chips">{(['master', 'r', 'g', 'b'] as const).map((c) => <button key={c} className={`chip ${ch === c ? 'active' : ''}`} style={ch === c ? { borderColor: CH_COLOR[c], color: CH_COLOR[c] } : undefined} onClick={() => setCh(c)}>{c === 'master' ? 'RGB' : c.toUpperCase()}</button>)}</div>
      <svg ref={svg} className="curve-box" width={SIZE} height={SIZE} onDoubleClick={(e) => { const p = fromEvent(e); save([...pts, p]) }}>
        {[0.25, 0.5, 0.75].map((v) => <g key={v} stroke="#2a2d3a"><line x1={PAD + v * (SIZE - 2 * PAD)} x2={PAD + v * (SIZE - 2 * PAD)} y1={PAD} y2={SIZE - PAD} /><line y1={PAD + v * (SIZE - 2 * PAD)} y2={PAD + v * (SIZE - 2 * PAD)} x1={PAD} x2={SIZE - PAD} /></g>)}
        <line x1={PAD} y1={SIZE - PAD} x2={SIZE - PAD} y2={PAD} stroke="#3a3d4c" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={CH_COLOR[ch]} strokeWidth={2} />
        {pts.map((p, i) => { const [x, y] = toXY(p); return <circle key={i} cx={x} cy={y} r={6} fill={CH_COLOR[ch]} stroke="#0b0c10" strokeWidth={2} style={{ cursor: 'grab' }} onPointerDown={(e) => drag(e, i)} onDoubleClick={(e) => { e.stopPropagation(); save(pts.filter((_, k) => k !== i)) }} /> })}
      </svg>
      <div className="faint" style={{ fontSize: 11 }}>Double-click the graph to add a point, drag to shape, double-click a point to remove it.</div>
    </Section>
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
  <Section title="Colour wheels" actions={<button className="btn sm ghost" onClick={() => set({ wheels: defaultGrade().wheels })}>Reset</button>}>
    <div className="wheel-grid">
      <Wheel label="Shadows (lift)" value={g.wheels.lift} onChange={(v) => set({ wheels: { ...g.wheels, lift: v } })} />
      <Wheel label="Midtones (gamma)" value={g.wheels.gamma} onChange={(v) => set({ wheels: { ...g.wheels, gamma: v } })} />
      <Wheel label="Highlights (gain)" value={g.wheels.gain} onChange={(v) => set({ wheels: { ...g.wheels, gain: v } })} />
    </div>
    <div className="faint" style={{ fontSize: 11 }}>Drag the puck toward a hue to tint that tonal range. Double-click a wheel to reset it.</div>
  </Section>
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
    <Section title="AI auto enhance">
      <button className="btn primary" disabled={busy || !clips.length} onClick={run}><Ic.Wand size={14} />{busy ? 'Analysing frames…' : 'Auto enhance'}</button>
      <div className="faint" style={{ fontSize: 11 }}>Samples frames, measures exposure, white balance, contrast and saturation, then sets ordinary grade sliders — every value stays editable.</div>
      {report && <ul style={{ margin: 0, paddingLeft: 16, fontSize: 11.5, color: 'var(--text-2)' }}>{report.map((r, i) => <li key={i}>{r}</li>)}</ul>}
    </Section>
  )
}

// ───────────────── lighting ─────────────────
const Lighting: React.FC<{ clips: Clip[]; g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ clips, g, set }) => {
  const project = useEditor((s) => s.project)!
  const d = useEditor((s) => s.dispatch)
  const [intensity, setIntensity] = useState(0.8)
  const c = clips[0]
  // layers below the selected clip that overlap it in time → "background"
  const order = new Map(project.tracks.map((t, i) => [t.id, i]))
  const below = project.clips.filter((o) => o.id !== c.id && (o.type === 'video' || o.type === 'image' || o.type === 'background') && order.get(o.trackId)! < order.get(c.trackId)! && o.start < clipEnd(c) && clipEnd(o) > c.start)
  const bgIds = below.map((o) => o.id)
  const bgExposure = below[0]?.grade.exposure ?? 0
  return (
    <>
      <Section title="Lighting presets">
        <Slider label="Intensity" value={intensity} min={0} max={1} step={0.01} def={0.8} onChange={setIntensity} />
        <div className="preset-grid">{LIGHTING_PRESETS.map((p) => <button key={p.id} className="preset" onClick={() => d({ action: 'apply_lighting', target: clips.map((x) => x.id), preset: p.id, intensity })}><b>{p.label}</b><span>{p.description}</span></button>)}</div>
        <div className="note">Lighting presets adjust tone, colour temperature, vignette and glow with the same FFmpeg-grade pipeline as colour grading. They are <b>not</b> AI relighting (which would re-render how light falls on the subject).</div>
      </Section>
      <Section title="Fine-tune">
        {(['exposure', 'shadows', 'highlights', 'temperature'] as const).map((k) => <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} value={g[k]} min={k === 'exposure' ? -3 : -1} max={k === 'exposure' ? 3 : 1} step={0.01} onChange={(v) => set({ [k]: v })} {...txn} />)}
        <Slider label="Vignette" value={g.vignette} min={0} max={1} step={0.01} onChange={(v) => set({ vignette: v })} {...txn} />
        <Slider label="Light glow" value={g.glow} min={0} max={1} step={0.01} onChange={(v) => set({ glow: v })} {...txn} />
      </Section>
      <Section title="Subject / background separation">
        {c.cutout ? <div className="badge ok" style={{ alignSelf: 'flex-start' }}>Subject isolated — sliders above affect the subject only</div>
          : <div className="note warn">Run <b>AI Tools → Remove background</b> on this clip to light the subject and background independently.</div>}
        {bgIds.length > 0 ? (
          <>
            <div className="faint" style={{ fontSize: 11 }}>Background layer: {below.map((b) => b.name).join(', ')}</div>
            <Slider label="BG brightness" value={bgExposure} min={-3} max={3} step={0.05} onChange={(v) => d({ action: 'adjust_color', target: bgIds, settings: { exposure: v } })} {...txn} />
            <Slider label="BG blur" value={below[0].blur} min={0} max={1} step={0.01} onChange={(v) => d({ action: 'set_blur', target: bgIds, blur: v })} {...txn} />
            <div className="row"><button className="btn sm" onClick={() => d({ action: 'apply_lighting', target: bgIds, preset: 'dim-background', intensity: 0.8 })}>Dim background</button>
              <button className="btn sm" onClick={() => d({ action: 'adjust_color', target: bgIds, settings: { temperature: 0.3, glow: 0.3 } })}>Warm glow</button>
              <button className="btn sm" onClick={() => d({ action: 'adjust_color', target: bgIds, settings: { temperature: -0.3, glow: 0.2 } })}>Cool glow</button></div>
          </>
        ) : <div className="faint" style={{ fontSize: 11 }}>No layer beneath this clip. Replace the background in AI Tools to get one you can light separately.</div>}
      </Section>
    </>
  )
}
