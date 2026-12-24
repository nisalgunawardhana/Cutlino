import React, { useState } from 'react'
import type { BlendMode, Clip } from '@shared/types'
import { BLEND_LABELS, LAYER_PRESETS, type LayerPreset } from '@shared/layers'
import { projectDuration } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { gradientCss } from '../composition/Composition'
import { ColorField, Section, Select, Slider, Toggle } from './ui'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
type Grad = Extract<NonNullable<Clip['background']>, { kind: 'gradient' }>
const cssBlend = (b: BlendMode | undefined) => (b === 'softlight' ? 'soft-light' : b === 'hardlight' ? 'hard-light' : b === 'addition' ? 'plus-lighter' : b ?? 'normal') as React.CSSProperties['mixBlendMode']
const GROUPS: [string, string[]][] = [
  ['Readability', ['bottom-shade', 'top-shade', 'caption-band', 'dim', 'fade-black']],
  ['Colour washes', ['sunset-wash', 'duotone-pink-blue', 'teal-orange', 'purple-haze', 'moon-blue', 'rose-tint', 'mint-tint', 'warm-tint']],
  ['Light effects', ['light-leak', 'golden-glow', 'spot-vignette', 'cool-glow']],
]

/** A tiny swatch showing the layer over a mid-tone “photo-like” backdrop, with its real blend mode. */
const Swatch: React.FC<{ p: LayerPreset }> = ({ p }) => (
  <div style={{ position: 'relative', height: 44, borderRadius: 6, overflow: 'hidden', background: 'linear-gradient(160deg,#9ca3af 0%,#6b7280 45%,#374151 100%)' }}>
    <div style={{ position: 'absolute', inset: 0, background: gradientCss(p.spec, 160, 44), opacity: p.opacity, mixBlendMode: cssBlend(p.blend) }} />
  </div>
)

export const LayersPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const playhead = useEditor((s) => s.playhead)
  const total = projectDuration(project)
  const [whole, setWhole] = useState(true)
  const [len, setLen] = useState(5)
  const layers = project.clips.filter((c) => c.type === 'background' && c.trackId.startsWith('layer'))
  const sel = project.clips.find((c) => selection.includes(c.id) && c.type === 'background')

  const add = (id: string) => {
    const s = useEditor.getState()
    s.dispatch({ action: 'add_layer', preset: id, start: whole ? 0 : playhead, duration: whole ? Math.max(1, total) : len })
    const added = useEditor.getState().project!.clips.filter((c) => c.type === 'background').pop()
    if (added) useEditor.getState().select([added.id])
  }

  return (
    <>
      <div className="panel-head"><h2>Layers</h2></div>
      <div className="panel-body">
        <Section title="Add a colour / gradient layer">
          <div className="faint" style={{ fontSize: 11 }}>Translucent gradients and colour washes on top of your video — for readability, mood and style. They sit below text and captions and are ordinary clips you can move, trim, fade and delete.</div>
          <Toggle label="Cover the whole video" on={whole} onChange={setWhole} />
          {!whole && <Slider label={`From playhead (${playhead.toFixed(1)}s) for`} value={len} min={0.5} max={30} step={0.5} def={5} unit="s" onChange={setLen} />}
          {GROUPS.map(([title, ids]) => (
            <div key={title}>
              <div className="label" style={{ margin: '8px 0 4px' }}>{title}</div>
              <div className="preset-grid">
                {ids.map((id) => LAYER_PRESETS.find((x) => x.id === id)).filter((x): x is LayerPreset => !!x).map((p) => (
                  <button key={p.id} className="preset" onClick={() => add(p.id)} style={{ padding: 6 }}><Swatch p={p} /><b style={{ marginTop: 5 }}>{p.label}</b><span>{p.description}</span></button>
                ))}
              </div>
            </div>
          ))}
          <button className="btn" onClick={() => { useEditor.getState().dispatch({ action: 'add_layer', start: whole ? 0 : playhead, duration: whole ? Math.max(1, total) : len }); const a = useEditor.getState().project!.clips.filter((c) => c.type === 'background').pop(); if (a) useEditor.getState().select([a.id]) }}>+ Blank custom layer</button>
        </Section>

        {layers.length > 0 && (
          <Section title="Layers in this project">
            {layers.map((c) => (
              <button key={c.id} className={`preset ${selection.includes(c.id) ? 'active' : ''}`} style={{ width: '100%' }} onClick={() => { useEditor.getState().select([c.id]); useEditor.getState().seek(c.start + 0.01) }}>
                <b>{c.name}</b><span>{c.start.toFixed(1)}s · {c.duration.toFixed(1)}s · {BLEND_LABELS[c.blend ?? 'normal']}</span>
              </button>
            ))}
          </Section>
        )}

        {sel ? <LayerEditor clip={sel} /> : <div className="note">Select a layer on the timeline (or in the list above) to edit its colours, blend mode and strength.</div>}
      </div>
    </>
  )
}

const LayerEditor: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const bg: Grad = c.background?.kind === 'gradient' ? c.background : { kind: 'gradient', from: c.background?.kind === 'solid' ? c.background.color : '#000000', to: c.background?.kind === 'solid' ? c.background.color : '#000000', angle: 0 }
  const set = (settings: Record<string, unknown>) => useEditor.getState().dispatch({ action: 'set_layer', target: c.id, settings } as never)
  const radial = bg.shape === 'radial'
  const fade = (edge: 'in' | 'out', on: boolean) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, [edge === 'in' ? 'transitionIn' : 'transitionOut']: on ? { type: 'fade', duration: Math.min(0.6, c.duration / 2) } : null } : x)) }))
  return (
    <Section title={`Edit · ${c.name}`}>
      <Select label="Shape" value={radial ? 'radial' : 'linear'} options={[{ value: 'linear', label: 'Linear gradient' }, { value: 'radial', label: 'Radial (spot)' }]} onChange={(v) => set({ shape: v })} />
      <ColorField label={radial ? 'Centre colour' : 'Start colour'} value={bg.from} onChange={(v) => set({ from: v })} />
      <Slider label={radial ? 'Centre opacity' : 'Start opacity'} value={bg.fromAlpha ?? 1} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ fromAlpha: v })} {...txn} />
      <ColorField label={radial ? 'Edge colour' : 'End colour'} value={bg.to} onChange={(v) => set({ to: v })} />
      <Slider label={radial ? 'Edge opacity' : 'End opacity'} value={bg.toAlpha ?? 1} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ toAlpha: v })} {...txn} />
      {!radial && <Slider label="Direction" value={bg.angle} min={0} max={360} step={1} def={0} unit="°" onChange={(v) => set({ angle: v })} {...txn} />}
      {radial && <>
        <Slider label="Centre X" value={bg.cx ?? 0.5} min={0} max={1} step={0.01} def={0.5} onChange={(v) => set({ cx: v })} {...txn} />
        <Slider label="Centre Y" value={bg.cy ?? 0.5} min={0} max={1} step={0.01} def={0.5} onChange={(v) => set({ cy: v })} {...txn} />
        <Slider label="Size" value={bg.radius ?? 0.8} min={0.1} max={1.6} step={0.01} def={0.8} onChange={(v) => set({ radius: v })} {...txn} />
      </>}
      <Slider label="Reach" value={bg.stop ?? 1} min={0.05} max={1} step={0.01} def={1} onChange={(v) => set({ stop: v })} {...txn} />
      <Select label="Blend mode" value={c.blend ?? 'normal'} options={(Object.keys(BLEND_LABELS) as BlendMode[]).map((b) => ({ value: b, label: BLEND_LABELS[b] }))} onChange={(v) => set({ blend: v })} />
      <Slider label="Strength" value={c.transform.opacity} min={0} max={1} step={0.01} def={1} onChange={(v) => set({ opacity: v })} {...txn} />
      <Toggle label="Fade in" on={!!c.transitionIn} onChange={(v) => fade('in', v)} />
      <Toggle label="Fade out" on={!!c.transitionOut} onChange={(v) => fade('out', v)} />
      <button className="btn danger" onClick={() => { useEditor.getState().dispatch({ action: 'delete', target: c.id }); useEditor.getState().select([]) }}>Delete layer</button>
      <div className="faint" style={{ fontSize: 11 }}>Tip: <b>Multiply</b> darkens and deepens colour, <b>Screen</b> and <b>Add</b> make glows, <b>Overlay</b> / <b>Soft light</b> tint while keeping contrast. Blend modes are shown in the preview and exported by FFmpeg.</div>
    </Section>
  )
}
