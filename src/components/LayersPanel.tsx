// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useState } from 'react'
import type { BlendMode, Clip } from '@shared/types'
import { BLEND_LABELS, LAYER_GROUPS, LAYER_PRESETS, layerPresetById, layerSettings } from '@shared/layers'
import { clipEnd, projectDuration } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { gradientCss } from '../composition/Composition'
import { ColorField, Group, InfoTip, Select, Slider, Toggle } from './ui'
import * as Ic from './icons'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
type Grad = Extract<NonNullable<Clip['background']>, { kind: 'gradient' }>
type Look = { spec: Grad; blend: BlendMode; opacity: number }
const cssBlend = (b: BlendMode | undefined) => (b === 'softlight' ? 'soft-light' : b === 'hardlight' ? 'hard-light' : b === 'addition' ? 'plus-lighter' : b ?? 'normal') as React.CSSProperties['mixBlendMode']

const gradOf = (c: Clip): Grad => {
  if (c.background?.kind === 'gradient') return c.background
  const color = c.background?.kind === 'solid' ? c.background.color : '#000000'
  return { kind: 'gradient', from: color, to: color, angle: 0 }
}
const lookOfClip = (c: Clip): Look => ({ spec: gradOf(c), blend: c.blend ?? 'normal', opacity: c.transform.opacity })
const patchClip = (id: string, patch: (c: Clip) => Partial<Clip>) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === id ? { ...x, ...patch(x) } : x)) }))

/** A tiny swatch showing the layer over a mid-tone “photo-like” backdrop, with its real blend mode. */
const Swatch: React.FC<{ look: Look; width?: number; height: number }> = ({ look, width = 160, height }) => (
  <span style={{ display: 'block', position: 'relative', height, borderRadius: 6, overflow: 'hidden', isolation: 'isolate', background: 'linear-gradient(160deg,#9ca3af 0%,#6b7280 45%,#374151 100%)' }}>
    <span style={{ position: 'absolute', inset: 0, background: gradientCss(look.spec, width, height), opacity: look.opacity, mixBlendMode: cssBlend(look.blend) }} />
  </span>
)

type Saved = Look & { label: string }
const SAVED_KEY = 'virello.layerStyles'
const loadSaved = (): Saved[] => { try { const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

/** Adds a layer, over the whole video or for `len` seconds from the playhead, and selects it. */
function addLayer(opts: { preset?: string; look?: Look; name?: string }, whole: boolean, len: number) {
  const s = useEditor.getState()
  s.beginTxn()
  try {
    const ok = s.dispatch({ action: 'add_layer', preset: opts.preset, settings: opts.look && layerSettings(opts.look), start: whole ? 0 : s.playhead, duration: whole ? Math.max(1, projectDuration(s.project!)) : len })
    const added = ok ? useEditor.getState().project!.clips.filter((c) => c.type === 'background').pop() : undefined
    if (added && opts.name) patchClip(added.id, () => ({ name: opts.name }))
    if (added) useEditor.getState().select([added.id])
  } finally { s.endTxn() }
}

type Tab = 'add' | 'mine'

export const LayersPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const [tab, setTab] = useState<Tab>('add')
  const [saved, setSaved] = useState(loadSaved)
  const layers = project.clips.filter((c) => c.type === 'background').sort((a, b) => a.start - b.start)
  const sel = layers.find((c) => selection.includes(c.id))
  const store = (next: Saved[]) => { setSaved(next); try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)) } catch { useEditor.getState().toast('error', 'This browser would not save the style') } }
  return (
    <>
      <div className="panel-head"><h2>Layers</h2>
        <InfoTip label="Layers">Translucent gradients and colour washes over your video, for readability, mood and style. They sit below text and captions and are ordinary clips you can move, trim, fade and delete.</InfoTip>
      </div>
      <div className="tabs cap-tabs">
        <button className={tab === 'add' ? 'active' : ''} onClick={() => setTab('add')}>Presets</button>
        <button className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}>My layers{layers.length > 0 && <span className="badge" style={{ marginLeft: 4 }}>{layers.length}</span>}</button>
      </div>
      <div className="panel-body cap-panel">
        {tab === 'add' ? <Presets sel={sel} saved={saved} onDelete={(i) => store(saved.filter((_, k) => k !== i))} onEdit={() => setTab('mine')} />
          : <>
            {layers.length === 0 && <div className="empty">No layers yet. Pick one under Presets.</div>}
            {layers.map((c) => <LayerRow key={c.id} clip={c} active={selection.includes(c.id)} />)}
            {layers.length > 0 && !sel && <div className="tool-status" style={{ justifyContent: 'center' }}>Select a layer to edit it</div>}
            {sel && <LayerEditor key={sel.id} clip={sel} onSave={() => { store([...saved, { ...lookOfClip(sel), label: `My layer ${saved.length + 1}` }]); useEditor.getState().toast('success', 'Saved under Presets → My styles') }} />}
          </>}
      </div>
    </>
  )
}

const Presets: React.FC<{ sel: Clip | undefined; saved: Saved[]; onDelete: (i: number) => void; onEdit: () => void }> = ({ sel, saved, onDelete, onEdit }) => {
  const playhead = useEditor((s) => s.playhead)
  const [whole, setWhole] = useState(true)
  const [len, setLen] = useState(5)
  const [cat, setCat] = useState('All')
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const groups = LAYER_GROUPS.filter((g) => cat === 'All' || cat === g.title)
    .map((g) => ({ ...g, items: g.ids.map((id) => layerPresetById(id)!).filter((p) => !q || `${p.label} ${p.description}`.toLowerCase().includes(q)) }))
    .filter((g) => g.items.length)
  const card = (key: React.Key, label: string, look: Look, title: string, onClick: () => void) => (
    <button key={key} className="text-card" title={title} onClick={onClick}><Swatch look={look} height={52} /><b>{label}</b></button>
  )
  return (
    <>
      {sel && <div className="text-layer active">
        <div className="row"><b className="grow layer-name">{sel.name}</b><button className="btn sm" onClick={onEdit}>Edit</button></div>
        <Slider label="Strength" value={sel.transform.opacity} min={0} max={1} step={0.01} def={1} onChange={(v) => useEditor.getState().dispatch({ action: 'set_layer', target: sel.id, settings: { opacity: v } })} {...txn} />
      </div>}
      <Toggle label="Cover the whole video" on={whole} onChange={setWhole} />
      {!whole && <Slider label={`From ${playhead.toFixed(1)}s for`} value={len} min={0.5} max={30} step={0.5} def={5} unit="s" onChange={setLen} />}
      <input className="input" type="search" placeholder={`Search ${LAYER_PRESETS.length} presets`} aria-label="Search presets" value={find} onChange={(e) => setFind(e.target.value)} style={{ marginTop: 6 }} />
      <div className="chips" style={{ margin: '8px 0 4px' }}>{['All', ...LAYER_GROUPS.map((g) => g.title)].map((c) => <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      {saved.length > 0 && cat === 'All' && !q && <>
        <div className="look-head layer-head"><b>My styles</b></div>
        <div className="preset-grid three">{saved.map((s, i) => (
          <div key={i} style={{ position: 'relative', display: 'grid' }}>
            {card(i, s.label, s, s.label, () => addLayer({ look: s, name: `Layer · ${s.label}` }, whole, len))}
            <button className="text-card-remove" title={`Delete ${s.label}`} aria-label={`Delete ${s.label}`} onClick={() => onDelete(i)}>✕</button>
          </div>
        ))}</div>
      </>}
      {groups.map((g) => <React.Fragment key={g.title}>
        <div className="look-head layer-head"><b>{g.title}</b><span>{g.items.length}</span></div>
        <div className="preset-grid three">{g.items.map((p) => card(p.id, p.label, p, p.description, () => addLayer({ preset: p.id }, whole, len)))}</div>
      </React.Fragment>)}
      {groups.length === 0 && <div className="empty">No preset matches “{find}”.</div>}
      <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} onClick={() => addLayer({}, whole, len)}><Ic.Plus size={14} />Blank custom layer</button>
    </>
  )
}

const LayerRow: React.FC<{ clip: Clip; active: boolean }> = ({ clip: c, active }) => {
  const open = () => { useEditor.getState().select([c.id]); useEditor.getState().seek(c.start + 0.01) }
  const duplicate = () => {
    const s = useEditor.getState()
    s.beginTxn()
    try {
      if (!s.dispatch({ action: 'add_layer', settings: layerSettings(lookOfClip(c)), start: c.start, duration: c.duration })) return
      const added = useEditor.getState().project!.clips.filter((x) => x.type === 'background').pop()!
      patchClip(added.id, () => ({ name: c.name, transitionIn: c.transitionIn, transitionOut: c.transitionOut }))
      useEditor.getState().select([added.id])
    } finally { s.endTxn() }
  }
  return (
    <div className={`layer-row ${active ? 'active' : ''}`}>
      <button className="layer-open" title="Select and go to this layer" onClick={open}>
        <span style={{ width: 52, flex: 'none' }}><Swatch look={lookOfClip(c)} width={52} height={34} /></span>
        <span className="grow"><b className="layer-name">{c.name}</b><small>{c.start.toFixed(1)}s · {c.duration.toFixed(1)}s · {BLEND_LABELS[c.blend ?? 'normal']}</small></span>
      </button>
      <button className="btn ghost sm icon" title="Duplicate" aria-label="Duplicate" onClick={duplicate}><Ic.Copy size={13} /></button>
      <button className="btn ghost sm icon danger" title="Delete" aria-label="Delete" onClick={() => useEditor.getState().dispatch({ action: 'delete', target: c.id })}><Ic.Trash size={13} /></button>
    </div>
  )
}

const DIRECTIONS = [[0, 'Bottom'], [180, 'Top'], [90, 'Left'], [270, 'Right']] as const

const LayerEditor: React.FC<{ clip: Clip; onSave: () => void }> = ({ clip: c, onSave }) => {
  const bg = gradOf(c)
  const set = (settings: Record<string, unknown>) => useEditor.getState().dispatch({ action: 'set_layer', target: c.id, settings } as never)
  const radial = bg.shape === 'radial'
  const preset = LAYER_PRESETS.find((p) => c.name === `Layer · ${p.label}`)
  const fade = (edge: 'transitionIn' | 'transitionOut', seconds: number) => patchClip(c.id, () => ({ [edge]: seconds > 0 ? { type: 'fade', duration: seconds } : null }))
  const maxFade = Math.min(3, c.duration / 2)
  const retime = (start: number, end: number) => {
    const p = useEditor.getState().project!
    if (end - start < 0.2) return useEditor.getState().toast('info', 'A layer needs to be at least 0.2s long')
    if (p.clips.some((o) => o.id !== c.id && o.trackId === c.trackId && o.start < end - 0.001 && clipEnd(o) > start + 0.001)) return useEditor.getState().toast('info', 'Another item on this track is in the way. Move it first.')
    patchClip(c.id, () => ({ start, duration: end - start }))
  }
  // where the footage ends, so a long layer doesn't count itself
  const videoEnd = () => Math.max(1, ...useEditor.getState().project!.clips.filter((o) => o.type !== 'background').map(clipEnd))
  return (
    <div style={{ marginTop: 12 }}>
      <input className="input" aria-label="Layer name" value={c.name} onChange={(e) => patchClip(c.id, () => ({ name: e.target.value }))} style={{ marginBottom: 8 }} />
      <Slider label="Strength" value={c.transform.opacity} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ opacity: v })} {...txn} />
      <div className="row" style={{ gap: 4 }}>
        <div className="grow"><Select label="Blend mode" value={c.blend ?? 'normal'} options={(Object.keys(BLEND_LABELS) as BlendMode[]).map((b) => ({ value: b, label: BLEND_LABELS[b] }))} onChange={(v) => set({ blend: v })} /></div>
        <InfoTip label="Blend mode">Multiply darkens and deepens colour. Screen and Add make glows. Overlay and Soft light tint while keeping contrast. Blend modes show in the preview and the export.</InfoTip>
      </div>

      <Group title="Colours" open>
        <ColorField label={radial ? 'Centre colour' : 'Start colour'} value={bg.from} onChange={(v) => set({ from: v })} />
        <Slider label={radial ? 'Centre opacity' : 'Start opacity'} value={bg.fromAlpha ?? 1} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ fromAlpha: v })} {...txn} />
        <ColorField label={radial ? 'Edge colour' : 'End colour'} value={bg.to} onChange={(v) => set({ to: v })} />
        <Slider label={radial ? 'Edge opacity' : 'End opacity'} value={bg.toAlpha ?? 1} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ toAlpha: v })} {...txn} />
        <button className="btn sm" onClick={() => set({ from: bg.to, to: bg.from, fromAlpha: bg.toAlpha ?? 1, toAlpha: bg.fromAlpha ?? 1 })}>Swap colours</button>
      </Group>

      <Group title="Shape" open>
        <Select label="Shape" value={radial ? 'radial' : 'linear'} options={[{ value: 'linear', label: 'Linear gradient' }, { value: 'radial', label: 'Radial (spot)' }]} onChange={(v) => set({ shape: v })} />
        {!radial && <>
          <div className="row" style={{ gap: 4 }}><span className="label" style={{ width: 66 }}>Starts at</span>{DIRECTIONS.map(([a, label]) => <button key={a} className={`chip ${bg.angle === a ? 'active' : ''}`} onClick={() => set({ angle: a })}>{label}</button>)}</div>
          <Slider label="Direction" value={bg.angle} min={0} max={360} step={1} def={0} unit="°" onChange={(v) => set({ angle: v })} {...txn} />
        </>}
        {radial && <>
          <Slider label="Centre X" value={bg.cx ?? 0.5} min={0} max={1} step={0.01} def={0.5} onChange={(v) => set({ cx: v })} {...txn} />
          <Slider label="Centre Y" value={bg.cy ?? 0.5} min={0} max={1} step={0.01} def={0.5} onChange={(v) => set({ cy: v })} {...txn} />
          <Slider label="Size" value={bg.radius ?? 0.8} min={0.1} max={1.6} step={0.01} def={0.8} onChange={(v) => set({ radius: v })} {...txn} />
        </>}
        <Slider label="Reach" value={bg.stop ?? 1} min={0.05} max={1} step={0.01} def={1} onChange={(v) => set({ stop: v })} {...txn} />
      </Group>

      <Group title="Timing & fades">
        <Toggle label="Fade in" on={!!c.transitionIn} onChange={(v) => fade('transitionIn', v ? Math.min(0.6, maxFade) : 0)} />
        {c.transitionIn && <Slider label="Fade in time" value={c.transitionIn.duration} min={0.1} max={maxFade} step={0.05} unit="s" onChange={(v) => fade('transitionIn', v)} {...txn} />}
        <Toggle label="Fade out" on={!!c.transitionOut} onChange={(v) => fade('transitionOut', v ? Math.min(0.6, maxFade) : 0)} />
        {c.transitionOut && <Slider label="Fade out time" value={c.transitionOut.duration} min={0.1} max={maxFade} step={0.05} unit="s" onChange={(v) => fade('transitionOut', v)} {...txn} />}
        <div className="tool-actions">
          <button className="btn sm" onClick={() => retime(useEditor.getState().playhead, clipEnd(c))}>Start here</button>
          <button className="btn sm" onClick={() => retime(c.start, useEditor.getState().playhead)}>End here</button>
          <button className="btn sm" onClick={() => retime(0, videoEnd())}>Whole video</button>
        </div>
      </Group>

      <div className="tool-actions" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={onSave}>Save my style</button>
        <button className="btn sm" disabled={!preset} title={preset ? `Back to the ${preset.label} preset` : 'Only for layers made from a preset'} onClick={() => preset && set(layerSettings(preset))}>Reset</button>
      </div>
    </div>
  )
}
