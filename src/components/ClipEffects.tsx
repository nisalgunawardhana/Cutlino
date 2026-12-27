// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Inspector sections for animation, background, keying, masks, speed tricks, tone and blur areas. */
import React, { useState } from 'react'
import { defaultBackdrop, MAX_LIGHTS, type Clip, type KeyProp, type Light, type LightKind, type Mask, type Region } from '@shared/types'
import { LIGHT_KINDS, LIGHT_LOOKS, newLight } from '@shared/lights'
import { baseValue, keyValue, regionAt, SPEED_RAMPS, type SpeedRampId } from '@shared/effects'
import { clipEnd } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { attempt, blurFace, freezeFrame, restoreBackground, reverseClip, setBackdrop } from '../lib/toolJobs'
import { CutStatus } from './CutStatus'
import { ColorField, Group, Section, Select, Slider, Toggle } from './ui'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
const d = () => useEditor.getState().dispatch

const PROPS: Record<KeyProp, { label: string; min: number; max: number; step: number }> = {
  x: { label: 'Position X', min: -1, max: 1, step: 0.005 }, y: { label: 'Position Y', min: -1, max: 1, step: 0.005 },
  scale: { label: 'Scale', min: 0.1, max: 4, step: 0.01 }, opacity: { label: 'Opacity', min: 0, max: 1, step: 0.01 }, volume: { label: 'Volume', min: 0, max: 2, step: 0.01 },
}

/** ◆ adds or removes a key at the playhead; once a value has keys, moving its slider keys it too. */
export const Keyframes: React.FC<{ clip: Clip; props: KeyProp[] }> = ({ clip: c, props }) => {
  const playhead = useEditor((s) => s.playhead)
  const seek = useEditor((s) => s.seek)
  const t = Math.max(0, Math.min(c.duration, playhead - c.start))
  const inside = playhead >= c.start - 0.001 && playhead <= clipEnd(c) + 0.001
  return (
    <Group title="Keyframes (animate)" changed={!!c.keys} onReset={() => props.forEach((prop) => d()({ action: 'remove_keyframe', target: c.id, prop }))}>
      {!inside && <div className="faint" style={{ fontSize: 11 }}>Move the playhead onto this clip to set keyframes.</div>}
      {props.map((prop) => {
        const keys = c.keys?.[prop] ?? []
        const here = keys.find((k) => Math.abs(k.t - t) < 0.04)
        const value = keyValue(c, prop, t, baseValue(c, prop))
        const prev = [...keys].reverse().find((k) => k.t < t - 0.04), next = keys.find((k) => k.t > t + 0.04)
        const set = (v: number) => (keys.length ? d()({ action: 'set_keyframe', target: c.id, prop, at: playhead, value: v })
          : d()(prop === 'volume' ? { action: 'set_audio', target: c.id, settings: { volume: v } } : { action: 'set_transform', target: c.id, settings: { [prop]: v } }))
        return (
          <div key={prop} className="key-row">
            <Slider {...PROPS[prop]} value={value} def={prop === 'scale' || prop === 'opacity' || prop === 'volume' ? 1 : 0} onChange={(v) => inside && set(v)} {...txn} />
            <div className="row key-nav">
              <button className="btn ghost sm" disabled={!prev} title="Previous keyframe" onClick={() => seek(c.start + prev!.t)}>‹</button>
              <button className={`btn ghost sm ${here ? 'active' : ''}`} disabled={!inside} title={here ? 'Remove keyframe' : 'Add keyframe here'} onClick={() => d()(here ? { action: 'remove_keyframe', target: c.id, prop, at: playhead } : { action: 'set_keyframe', target: c.id, prop, at: playhead, value })}>◆</button>
              <button className="btn ghost sm" disabled={!next} title="Next keyframe" onClick={() => seek(c.start + next!.t)}>›</button>
              <span className="faint">{keys.length || ''}</span>
            </div>
          </div>
        )
      })}
      <div className="faint" style={{ fontSize: 11 }}>Add one ◆, move the playhead, then change the value: it glides between the two. Animated values override the sliders above.</div>
    </Group>
  )
}

const COLORS = ['#000000', '#ffffff', '#111827', '#1e3a8a', '#14532d', '#7f1d1d']
/** Lights and neon designs on the background only; the person stays in front of them. */
const BackgroundLights: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const lights = c.backdrop?.lights ?? []
  // the first light also starts the cut-out, and dims the room a little so the light shows
  const save = (next: Light[]) => (c.backdrop ? d()({ action: 'set_backdrop', target: c.id, settings: { lights: next } })
    : setBackdrop(c.id, { ...defaultBackdrop(), blur: 0, brightness: -0.25, lights: next }))
  const set = (i: number, patch: Partial<Light>) => save(lights.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <Group title="Background lights" changed={!!lights.length} onReset={() => save([])}>
      <div className="chips">{LIGHT_LOOKS.map((look) => <button key={look.id} className="chip" onClick={() => save(look.lights)}>{look.label}</button>)}</div>
      <Select value="" options={[{ value: '', label: lights.length >= MAX_LIGHTS ? `Up to ${MAX_LIGHTS} lights` : 'Add a light…' }, ...(lights.length >= MAX_LIGHTS ? [] : LIGHT_KINDS)]} onChange={(kind) => kind && save([...lights, newLight(kind as LightKind)])} />
      {lights.map((l, i) => {
        const name = LIGHT_KINDS.find((k) => k.value === l.kind)!.label
        const slider = (label: string, prop: 'intensity' | 'x' | 'y' | 'size' | 'thickness' | 'angle', min: number, max: number, step = 0.01) =>
          <Slider label={label} value={l[prop]} min={min} max={max} step={step} def={newLight(l.kind)[prop]} onChange={(v) => set(i, { [prop]: v })} {...txn} />
        return (
          <Group key={i} title={`${i + 1}. ${name}`} open={lights.length === 1}>
            <ColorField label="Colour" value={l.color} onChange={(color) => set(i, { color })} />
            {slider('Brightness', 'intensity', 0, 1.5)}
            {slider(l.kind === 'bokeh' ? 'Dot size' : 'Size', 'size', 0.05, 1.5)}
            {slider(l.kind === 'glow' || l.kind === 'bokeh' ? 'Softness' : l.kind === 'beam' ? 'Spread' : 'Thickness', 'thickness', 0, 1)}
            {slider('Position X', 'x', 0, 1)}
            {slider('Position Y', 'y', 0, 1)}
            {(l.kind === 'strip' || l.kind === 'hexagons' || l.kind === 'beam') && slider('Angle', 'angle', -180, 180, 1)}
            <button className="btn sm danger" onClick={() => save(lights.filter((_, j) => j !== i))}>Remove light</button>
          </Group>
        )
      })}
    </Group>
  )
}

export const BackgroundSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const media = useEditor((s) => s.media)
  const b = c.backdrop
  const run = (settings: Parameters<typeof setBackdrop>[1]) => setBackdrop(c.id, settings)
  const change = (settings: Parameters<typeof setBackdrop>[1]) => d()({ action: 'set_backdrop', target: c.id, settings })
  const pictures = Object.values(media).filter((m) => (m.kind === 'image' || m.kind === 'video') && m.id !== c.mediaId && !m.parentId)
  const kind = !b ? 'none' : b.mediaId ? 'media' : b.color ? 'color' : 'original'
  return (
    <Section title="Background" actions={b && <button className="btn sm ghost" onClick={() => restoreBackground(c.id)}>Restore</button>}>
      {!b && <>
        <button className="btn sm primary" onClick={() => run({ ...defaultBackdrop(), blur: 0.4 })}>Blur background</button>
        <button className="btn sm" onClick={() => run({ ...defaultBackdrop(), blur: 0 })}>Edit background…</button>
        <div className="faint" style={{ fontSize: 11 }}>The person is cut out first, which can take longer than the clip. You can keep editing.</div>
      </>}
      {b && <>
        <CutStatus />
        <Select label="Show" value={kind} options={[{ value: 'original', label: 'My background' }, { value: 'color', label: 'A colour' }, { value: 'media', label: 'Image or video' }]}
          onChange={(v) => change(v === 'original' ? { color: null, mediaId: null } : v === 'color' ? { color: '#111827', mediaId: null } : { color: null, mediaId: pictures[0]?.id ?? null })} />
        {kind === 'color' && <>
          <ColorField label="Colour" value={b.color!} onChange={(color) => change({ color })} />
          <div className="chips">{COLORS.map((color) => <button key={color} className="swatch" style={{ background: color }} title={color} onClick={() => change({ color })} />)}</div>
        </>}
        {kind === 'media' && <Select label="File" value={b.mediaId!} options={pictures.map((m) => ({ value: m.id, label: m.name }))} onChange={(mediaId) => change({ mediaId })} />}
        {kind === 'media' && !pictures.length && <div className="faint" style={{ fontSize: 11 }}>Import an image or video first.</div>}
        {kind !== 'color' && <Slider label="Blur" value={b.blur} min={0} max={1} step={0.01} def={0.4} onChange={(blur) => change({ blur })} {...txn} />}
        <Slider label="Brightness" value={b.brightness} min={-1} max={1} step={0.01} def={0} onChange={(brightness) => change({ brightness })} {...txn} />
        <Slider label="Saturation" value={b.saturation} min={-1} max={1} step={0.01} def={0} onChange={(saturation) => change({ saturation })} {...txn} />
      </>}
      <BackgroundLights clip={c} />
    </Section>
  )
}

const defaultMask = (): Mask => ({ shape: 'ellipse', x: 0.5, y: 0.5, w: 0.7, h: 0.7, feather: 0.08, invert: false })
export const KeyAndMask: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const k = c.chroma, m = c.mask
  const key = (patch: Partial<NonNullable<Clip['chroma']>>) => d()({ action: 'set_chroma', target: c.id, chroma: { ...(k ?? { color: 'green', similarity: 0.15, softness: 0.15, spill: true }), ...patch } })
  const mask = (patch: Partial<Mask>) => d()({ action: 'set_mask', target: c.id, mask: { ...(m ?? defaultMask()), ...patch } })
  return (
    <>
      <Group title="Green screen" changed={!!k} onReset={() => d()({ action: 'set_chroma', target: c.id, chroma: null })}>
        <Toggle label="Remove a screen colour" on={!!k} onChange={(on) => d()({ action: 'set_chroma', target: c.id, chroma: on ? { color: 'green', similarity: 0.15, softness: 0.15, spill: true } : null })} />
        {k && <>
          <Select label="Screen" value={k.color} options={[{ value: 'green', label: 'Green' }, { value: 'blue', label: 'Blue' }, { value: 'red', label: 'Red' }]} onChange={(v) => key({ color: v as 'green' })} />
          <Slider label="Keep strength" value={k.similarity} min={0} max={0.8} step={0.01} def={0.15} onChange={(similarity) => key({ similarity })} {...txn} />
          <Slider label="Edge softness" value={k.softness} min={0.01} max={0.6} step={0.01} def={0.15} onChange={(softness) => key({ softness })} {...txn} />
          <Toggle label="Remove colour spill" on={k.spill} onChange={(spill) => key({ spill })} />
          <div className="faint" style={{ fontSize: 11 }}>Put the new background on a track below this clip.</div>
        </>}
      </Group>
      <Group title="Mask" changed={!!m} onReset={() => d()({ action: 'set_mask', target: c.id, mask: null })}>
        <Toggle label="Show only one area" on={!!m} onChange={(on) => d()({ action: 'set_mask', target: c.id, mask: on ? defaultMask() : null })} />
        {m && <>
          <Select label="Shape" value={m.shape} options={[{ value: 'ellipse', label: 'Ellipse' }, { value: 'rect', label: 'Rectangle' }]} onChange={(v) => mask({ shape: v as 'rect' })} />
          <Slider label="Centre X" value={m.x} min={0} max={1} step={0.005} def={0.5} onChange={(x) => mask({ x })} {...txn} />
          <Slider label="Centre Y" value={m.y} min={0} max={1} step={0.005} def={0.5} onChange={(y) => mask({ y })} {...txn} />
          <Slider label="Width" value={m.w} min={0.05} max={1.5} step={0.005} def={0.7} onChange={(w) => mask({ w })} {...txn} />
          <Slider label="Height" value={m.h} min={0.05} max={1.5} step={0.005} def={0.7} onChange={(h) => mask({ h })} {...txn} />
          <Slider label="Feather" value={m.feather} min={0} max={0.5} step={0.005} def={0.08} onChange={(feather) => mask({ feather })} {...txn} />
          <Toggle label="Invert" on={m.invert} onChange={(invert) => mask({ invert })} />
        </>}
      </Group>
    </>
  )
}

export const SpeedTools: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const [busy, setBusy] = useState<string | null>(null)
  const run = (name: string, fn: () => Promise<unknown>) => { setBusy(name); fn().catch((e) => useEditor.getState().toast('error', e.message)).finally(() => setBusy(null)) }
  return (
    <Section title="Speed ramp, freeze, reverse">
      <Select value="" options={[{ value: '', label: 'Add a speed ramp…' }, ...Object.entries(SPEED_RAMPS).map(([value, r]) => ({ value, label: r.label }))]} onChange={(v) => v && d()({ action: 'speed_ramp', target: c.id, preset: v as SpeedRampId })} />
      {c.type === 'video' && <div className="row">
        <button className="btn sm" disabled={!!busy} title="Hold the picture at the playhead for 2 seconds" onClick={() => run('freeze', () => freezeFrame(c.id))}>{busy === 'freeze' ? 'Freezing…' : 'Freeze frame'}</button>
        <button className={`btn sm ${c.reversed ? 'active' : ''}`} disabled={!!busy} onClick={() => run('reverse', () => reverseClip(c.id))}>{busy === 'reverse' ? 'Reversing…' : c.reversed ? 'Play forwards' : 'Reverse'}</button>
      </div>}
    </Section>
  )
}

export const ToneSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const eq = c.audio.eq ?? { low: 0, mid: 0, high: 0 }
  return (
    <Group title="Equaliser" changed={!!(eq.low || eq.mid || eq.high)} onReset={() => d()({ action: 'set_audio', target: c.id, settings: { eq: { low: 0, mid: 0, high: 0 } } })}>
      {(['low', 'mid', 'high'] as const).map((b) => <Slider key={b} label={{ low: 'Bass', mid: 'Middle', high: 'Treble' }[b]} value={eq[b]} min={-12} max={12} step={0.5} def={0} unit="dB" onChange={(v) => d()({ action: 'set_audio', target: c.id, settings: { eq: { ...eq, [b]: v } } })} {...txn} />)}
      <div className="faint" style={{ fontSize: 11 }}>Heard on export and in Audio → before / after.</div>
    </Group>
  )
}

export const PrivacyBlur: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const [busy, setBusy] = useState(false)
  const go = (pixelate: number) => { setBusy(true); attempt(() => blurFace(c.id, pixelate).finally(() => setBusy(false))) }
  return (
    <Section title="Blur a face">
      <div className="row"><button className="btn sm" disabled={busy} onClick={() => go(0)}>{busy ? 'Tracking…' : 'Blur face'}</button><button className="btn sm" disabled={busy} onClick={() => go(0.4)}>Pixelate face</button></div>
      <div className="faint" style={{ fontSize: 11 }}>Follows the most prominent face in this clip. Check the result before publishing: fast movement or a turned head can be missed.</div>
    </Section>
  )
}

/** Controls for an adjustment layer; with a region it blurs or pixelates one area, which can move. */
export const AdjustmentSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const playhead = useEditor((s) => s.playhead)
  const r = c.region
  const t = Math.max(0, Math.min(c.duration, playhead - c.start))
  const [moving, setMoving] = useState((r?.path.length ?? 0) > 1)
  const set = (settings: Partial<Region>) => d()({ action: 'set_region', target: c.id, settings })
  const move = (patch: { cx?: number; cy?: number }) => {
    const at = { ...regionAt(r!, t), ...patch }
    if (!moving) return set({ path: [{ t: 0, ...at }] })
    set({ path: [...r!.path.filter((k) => Math.abs(k.t - t) >= 0.04), { t: +t.toFixed(3), ...at }].sort((a, b) => a.t - b.t).slice(0, 80) })
  }
  return (
    <>
      <Section title={r ? 'Blur area' : 'Adjustment layer'}>
        <Slider label="Blur" value={c.blur} min={0} max={1} step={0.01} onChange={(v) => d()({ action: 'set_blur', target: c.id, blur: v })} {...txn} />
        {r && <>
          <Slider label="Pixelate" value={r.pixelate} min={0} max={1} step={0.01} onChange={(pixelate) => set({ pixelate })} {...txn} />
          <Select label="Shape" value={r.shape} options={[{ value: 'ellipse', label: 'Ellipse' }, { value: 'rect', label: 'Rectangle' }]} onChange={(v) => set({ shape: v as 'rect' })} />
          <Slider label="Centre X" value={regionAt(r, t).cx} min={0} max={1} step={0.005} def={0.5} onChange={(cx) => move({ cx })} {...txn} />
          <Slider label="Centre Y" value={regionAt(r, t).cy} min={0} max={1} step={0.005} def={0.5} onChange={(cy) => move({ cy })} {...txn} />
          <Slider label="Width" value={r.w} min={0.03} max={1} step={0.005} def={0.3} onChange={(w) => set({ w })} {...txn} />
          <Slider label="Height" value={r.h} min={0.03} max={1} step={0.005} def={0.3} onChange={(h) => set({ h })} {...txn} />
          <Slider label="Feather" value={r.feather} min={0} max={0.3} step={0.005} def={0.04} onChange={(feather) => set({ feather })} {...txn} />
          <Toggle label="Move over time (keys at the playhead)" on={moving} onChange={(v) => { setMoving(v); if (!v) set({ path: [{ t: 0, ...regionAt(r, t) }] }) }} />
        </>}
        <button className="btn sm" onClick={() => useEditor.getState().setWorkspace('color')}>Colour &amp; lighting →</button>
        <div className="faint" style={{ fontSize: 11 }}>Affects everything on the tracks below. Text and captions stay sharp.</div>
      </Section>
    </>
  )
}
