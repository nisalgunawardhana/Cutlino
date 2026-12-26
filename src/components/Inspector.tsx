// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { hasDetachedAudio, isLinkedAV } from '@shared/timeline'
import React from 'react'
import type { Clip, TextStyle } from '@shared/types'
import { TEXT_ANIMATIONS } from '@shared/textLibrary'
import { PLATFORMS } from '@shared/formats'
import { clipEnd, fmtTime } from '@shared/timeline'
import { MIN_KEEP } from '@shared/crop'
import { mainTrackId } from '@shared/magnet'
import { arrangeClip, type Arrange } from '@shared/stack'
import type { LayoutKind } from '@shared/layout'
import { isBehind, missingSubjects, subjectWindows } from '@shared/behind'
import { redoCutout } from '../lib/autoCutout'
import { CutStatus } from './CutStatus'
import { useEditor } from '../store/editor'
import { AdjustmentSection, BackgroundSection, KeyAndMask, Keyframes, PrivacyBlur, SpeedTools, ToneSection } from './ClipEffects'
import { AlignGrid } from './PositionMenu'
import { ColorField, NumberInput, Section, Select, Slider, Toggle } from './ui'
import { FontPicker } from './FontPicker'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }

export const Inspector: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const clips = selection.map((id) => project.clips.find((c) => c.id === id)).filter((c): c is Clip => !!c)
  return (
    <>
      <div className="panel-head"><h2>{clips.length === 0 ? 'Project' : clips.length > 1 ? `${clips.length} clips selected` : 'Clip'}</h2>{clips.length === 1 && <span className="badge">{clips[0].type}</span>}</div>
      <div className="panel-body">{clips.length === 0 ? <ProjectSettings /> : clips.length === 1 ? <ClipInspector clip={clips[0]} /> : <MultiInspector clips={clips} />}</div>
    </>
  )
}

const ProjectSettings: React.FC = () => {
  const p = useEditor((s) => s.project)!
  const set = (patch: Partial<typeof p.settings>) => useEditor.getState().mutate((x) => ({ ...x, settings: { ...x.settings, ...patch } }))
  return (
    <>
      <Section title="Format">
        <Select value={(PLATFORMS.find((x) => x.id === p.settings.platform && x.width === p.settings.width && x.height === p.settings.height) ?? PLATFORMS.find((x) => x.width === p.settings.width && x.height === p.settings.height))?.id ?? 'custom'} options={[...PLATFORMS.map((x) => ({ value: x.id, label: `${x.label} · ${x.width}×${x.height}` })), { value: 'custom', label: 'Custom' }]}
          onChange={(v) => v !== 'custom' && useEditor.getState().dispatch({ action: 'set_format', platform: v })} />
        <div className="field"><span className="label">Width</span><span /><NumberInput value={p.settings.width} min={64} max={7680} digits={0} onChange={(v) => set({ width: Math.round(v / 2) * 2, platform: null })} /></div>
        <div className="field"><span className="label">Height</span><span /><NumberInput value={p.settings.height} min={64} max={4320} digits={0} onChange={(v) => set({ height: Math.round(v / 2) * 2, platform: null })} /></div>
        <Select label="Frame rate" value={String(p.settings.fps)} options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} fps` }))} onChange={(v) => set({ fps: +v })} />
        <ColorField label="Canvas colour" value={p.settings.background} onChange={(v) => set({ background: v })} />
      </Section>
      <div className="note" style={{ marginTop: 14 }}>Select a clip on the timeline to edit its transform, speed, transitions and audio. Changing the format re-fits every clip on export; use <b>AI Tools → Auto-reframe</b> to keep a speaker in frame when going vertical.</div>
    </>
  )
}

const MultiInspector: React.FC<{ clips: Clip[] }> = ({ clips }) => {
  const ids = clips.map((c) => c.id)
  const d = useEditor.getState().dispatch
  return (
    <>
      <Section title="Selection">
        <div className="muted">{clips.length} clips · {fmtTime(Math.min(...clips.map((c) => c.start)))} → {fmtTime(Math.max(...clips.map(clipEnd)))}</div>
        <div className="row"><button className="btn sm" onClick={() => d({ action: 'delete', target: ids })}>Delete</button></div>
      </Section>
      <Section title="Speed">
        <Slider label="Speed" value={clips[0].speed} min={0.25} max={4} step={0.05} def={1} onChange={(v) => d({ action: 'set_speed', target: ids, speed: v })} {...txn} unit="×" />
      </Section>
      <Section title="Color"><button className="btn sm" onClick={() => useEditor.getState().setWorkspace('color')}>Open colour grading</button></Section>
    </>
  )
}

const ClipInspector: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const d = useEditor((s) => s.dispatch)
  const media = useEditor((s) => (c.mediaId ? s.media[c.mediaId] : undefined))
  const tracks = useEditor((s) => s.project!.tracks)
  const tr = c.transform
  const setT = (settings: Partial<Clip['transform']>) => d({ action: 'set_transform', target: c.id, settings })
  const visual = c.type === 'video' || c.type === 'image' || c.type === 'text'
  const hasAudio = c.type === 'audio' || (c.type === 'video' && media?.hasAudio)
  const timed = c.type === 'video' || c.type === 'audio'
  return (
    <>
      <Section title="Clip">
        <input className="input" value={c.name} onChange={(e) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)) }))} />
        <div className="field"><span className="label">Start</span><span className="faint mono" style={{ fontSize: 11 }}>{fmtTime(c.start)}</span><NumberInput value={c.start} min={0} digits={2} onChange={(v) => d({ action: 'move', target: c.id, start: v })} /></div>
        <div className="field"><span className="label">Duration</span><span className="faint mono" style={{ fontSize: 11 }}>{fmtTime(c.duration)}</span><NumberInput value={c.duration} min={0.1} digits={2} onChange={(v) => d({ action: 'trim', target: c.id, end: c.start + v })} /></div>
        <Select label="Track" value={c.trackId} options={tracks.filter((t) => (t.kind === 'audio') === (c.type === 'audio')).map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => d({ action: 'move', target: c.id, start: c.start, trackId: v })} />
        <div className="row"><button className="btn sm" onClick={() => useEditor.getState().splitAtPlayhead()}>Split</button><button className="btn sm" onClick={() => d({ action: 'duplicate', target: c.id })}>Duplicate</button><button className="btn sm danger" onClick={() => { d({ action: 'delete', target: c.id, ripple: useEditor.getState().ripple }); useEditor.getState().select([]) }}>Delete</button></div>
      </Section>

      {c.type === 'adjustment' && <AdjustmentSection clip={c} />}
      {c.type === 'video' && <BackgroundSection clip={c} />}
      {visual && <BehindSection clip={c} />}
      {(c.type === 'video' || c.type === 'image') && <ScreenSection clip={c} />}
      {c.type === 'text' && c.text && <TextSection clip={c} />}
      {c.type === 'background' && c.background && (
        <Section title="Background">
          <Select value={c.background.kind} options={[{ value: 'solid', label: 'Solid colour' }, { value: 'gradient', label: 'Gradient' }]}
            onChange={(v) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, background: v === 'solid' ? { kind: 'solid', color: '#111827' } : { kind: 'gradient', from: '#1e3a8a', to: '#7c3aed', angle: 135 } } : x)) }))} />
          {c.background.kind === 'solid' && <ColorField label="Colour" value={c.background.color} onChange={(v) => setBg(c, { kind: 'solid', color: v })} />}
          {c.background.kind === 'gradient' && <>
            <ColorField label="From" value={c.background.from} onChange={(v) => setBg(c, { ...(c.background as any), from: v })} />
            <ColorField label="To" value={c.background.to} onChange={(v) => setBg(c, { ...(c.background as any), to: v })} />
            <Slider label="Angle" value={c.background.angle} min={0} max={360} step={1} def={135} onChange={(v) => setBg(c, { ...(c.background as any), angle: v })} {...txn} />
          </>}
        </Section>
      )}

      {visual && c.type !== 'text' && (
        <Section title="Transform" actions={<button className="btn sm ghost" onClick={() => d({ action: 'set_transform', target: c.id, settings: { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, opacity: 1, crop: { l: 0, t: 0, r: 0, b: 0 } } })}>Reset</button>}>
          <Select label="Fit" value={tr.fit} options={[{ value: 'contain', label: 'Fit (letterbox)' }, { value: 'cover', label: 'Fill (crop to frame)' }, { value: 'fill', label: 'Stretch' }]} onChange={(v) => setT({ fit: v as any })} />
          <Slider label="Scale" value={tr.scale} min={0.1} max={4} step={0.01} def={1} onChange={(v) => setT({ scale: v })} {...txn} />
          <div className="pos-inline"><AlignGrid /></div>
          <Slider label="Rotation" value={tr.rotation} min={-180} max={180} step={0.5} def={0} onChange={(v) => setT({ rotation: v })} {...txn} unit="°" />
          <Slider label="Opacity" value={tr.opacity} min={0} max={1} step={0.01} def={1} onChange={(v) => setT({ opacity: v })} {...txn} />
          <div className="row"><button className={`btn sm ${tr.flipH ? 'active' : ''}`} onClick={() => setT({ flipH: !tr.flipH })}>Flip H</button><button className={`btn sm ${tr.flipV ? 'active' : ''}`} onClick={() => setT({ flipV: !tr.flipV })}>Flip V</button>
            <button className="btn sm" onClick={() => setT({ rotation: ((tr.rotation + 90 + 180) % 360) - 180 })}>Rotate 90°</button></div>
        </Section>
      )}
      {visual && c.type !== 'text' && (
        <Section title="Crop">
          {c.type !== 'background' && <button className="btn sm" onClick={() => useEditor.getState().openCrop(c.id)}>Crop on preview…</button>}
          {(['l', 't', 'r', 'b'] as const).map((k) => <Slider key={k} label={{ l: 'Left', t: 'Top', r: 'Right', b: 'Bottom' }[k]} value={tr.crop[k]} min={0} max={0.9} step={0.005} onChange={(v) => setT({ crop: { ...tr.crop, [k]: Math.min(v, 1 - MIN_KEEP - tr.crop[({ l: 'r', t: 'b', r: 'l', b: 't' } as const)[k]]) } })} {...txn} />)}
        </Section>
      )}
      {c.type === 'text' && (
        <Section title="Position">
          <div className="pos-inline"><AlignGrid /></div>
          <Slider label="Scale" value={tr.scale} min={0.2} max={4} step={0.01} def={1} onChange={(v) => setT({ scale: v })} {...txn} />
          <Slider label="Rotation" value={tr.rotation} min={-180} max={180} step={0.5} def={0} onChange={(v) => setT({ rotation: v })} {...txn} unit="°" />
          <Slider label="Opacity" value={tr.opacity} min={0} max={1} step={0.01} def={1} onChange={(v) => setT({ opacity: v })} {...txn} />
        </Section>
      )}

      {(c.type === 'video' || c.type === 'image' || c.type === 'audio') && (
        <Section title="Animate &amp; effects">
          <Keyframes clip={c} props={c.type === 'audio' ? ['volume'] : hasAudio ? ['x', 'y', 'scale', 'opacity', 'volume'] : ['x', 'y', 'scale', 'opacity']} />
          {c.type !== 'audio' && <KeyAndMask clip={c} />}
          {hasAudio && <ToneSection clip={c} />}
        </Section>
      )}
      {timed && <SpeedTools clip={c} />}
      {c.type === 'video' && <PrivacyBlur clip={c} />}

      {timed && (
        <Section title="Speed">
          <Slider label="Speed" value={c.speed} min={0.25} max={4} step={0.05} def={1} onChange={(v) => d({ action: 'set_speed', target: c.id, speed: v })} {...txn} unit="×" />
          <div className="chips">{[0.5, 0.75, 1, 1.5, 2, 3].map((s) => <button key={s} className={`chip ${c.speed === s ? 'active' : ''}`} onClick={() => d({ action: 'set_speed', target: c.id, speed: s })}>{s}×</button>)}</div>
          {c.type === 'video' && c.speed !== 1 && <div className="faint" style={{ fontSize: 11 }}>Audio is time-stretched without pitch change on export.</div>}
        </Section>
      )}

      {(c.type === 'video' || c.type === 'image' || c.type === 'text') && (
        <Section title="Transitions">
          <TransitionRow clip={c} edge="in" /><TransitionRow clip={c} edge="out" />
        </Section>
      )}

      {hasAudio && (
        <Section title="Audio">
          <AudioLinkButtons clip={c} />
          <Slider label="Volume" value={c.audio.volume} min={0} max={2} step={0.01} def={1} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { volume: v } })} {...txn} />
          <Toggle label="Mute" on={c.audio.muted} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { muted: v } })} />
          <Slider label="Fade in" value={c.audio.fadeIn} min={0} max={Math.max(1, c.duration / 2)} step={0.05} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { fadeIn: v } })} {...txn} unit="s" />
          <Slider label="Fade out" value={c.audio.fadeOut} min={0} max={Math.max(1, c.duration / 2)} step={0.05} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { fadeOut: v } })} {...txn} unit="s" />
          <Select label="Role" value={c.audio.role} options={[{ value: 'voice', label: 'Voice / dialogue' }, { value: 'music', label: 'Music' }, { value: 'sfx', label: 'Sound effect' }, { value: 'other', label: 'Other' }]} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { role: v as any } })} />
          <Toggle label="Noise reduction" on={c.audio.denoise} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { denoise: v } })} />
          <Toggle label="Voice enhance" on={c.audio.enhanceVoice} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { enhanceVoice: v } })} />
          <Slider label="AI noise reduction" value={c.audio.voiceClean ?? 0} min={0} max={1} step={0.05} def={0} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { voiceClean: v } })} onStart={() => useEditor.getState().beginTxn()} onEnd={() => useEditor.getState().endTxn()} />
          <Toggle label="Even out volume" on={!!c.audio.leveler} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { leveler: v } })} />
          {c.audio.role === 'music' && <Toggle label="Duck under voice" on={c.audio.duck} onChange={(v) => d({ action: 'set_audio', target: c.id, settings: { duck: v } })} />}
          <div className="faint" style={{ fontSize: 11 }}>Noise reduction, voice enhance, ducking and fades &gt; 100% volume are applied by FFmpeg on export; the live preview plays volume, mute and fades only.</div>
        </Section>
      )}

      {(c.type === 'video' || c.type === 'image') && (
        <Section title="Effects">
          <Slider label="Blur" value={c.blur} min={0} max={1} step={0.01} onChange={(v) => d({ action: 'set_blur', target: c.id, blur: v })} {...txn} />
          {c.cutout && <div className="row" style={{ justifyContent: 'space-between' }}><span className="badge ok">Background removed ({c.cutout.model})</span><button className="btn sm ghost" onClick={() => d({ action: 'set_cutout', target: c.id, cutout: null })}>Restore</button></div>}
          {c.reframe && <div className="row" style={{ justifyContent: 'space-between' }}><span className="badge ok">Auto-reframed ({c.reframe.keyframes.length} keys)</span><button className="btn sm ghost" onClick={() => d({ action: 'set_reframe', target: c.id, reframe: null })}>Remove</button></div>}
          <button className="btn sm" onClick={() => useEditor.getState().setWorkspace('color')}>Colour &amp; lighting →</button>
        </Section>
      )}
    </>
  )
}

const BehindSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const project = useEditor((s) => s.project!)
  if (c.trackId === mainTrackId(project)) return null
  const patch = (x: Partial<Clip>) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, ...x } : y)) }))
  const on = !!c.behind
  const windows = isBehind(project, c) ? subjectWindows(project).filter((w) => w.start < c.start + c.duration && w.end > c.start) : []
  const missing = windows.length > 0 && missingSubjects(project).some((n) => windows.some((w) => w.clip.id === n.clipId))
  const big = () => {
    const t = c.text!
    useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((y) => (y.id === c.id ? {
      ...y, transform: { ...y.transform, x: 0, y: -0.22, scale: 1 },
      text: { ...t, style: { ...t.style, font: 'Anton', size: 320, weight: 400, color: '#ffd60a', uppercase: true, box: false, lineSpacing: 1.05, align: 'center' } },
    } : y)) }))
  }
  return (
    <Section title="Behind me">
      <Toggle label="Behind me" on={on} onChange={(v) => { patch(v ? { behind: { outline: 8, color: '#ffffff' }, onTop: false } : { behind: null }) }} />
      {on && <>
        {!windows.length && <div className="faint" style={{ fontSize: 11 }}>No main video plays while this item is on screen, so there is nobody to put it behind.</div>}
        <CutStatus />
        {windows.length > 0 && !missing && <button className="btn sm" title="Cuts you out again with the latest model" onClick={redoCutout}>Redo cut-out</button>}
        <Slider label="White outline" value={c.behind!.outline} min={0} max={30} step={1} def={8} onChange={(outline) => patch({ behind: { ...c.behind!, outline } })} onStart={() => useEditor.getState().beginTxn()} onEnd={() => useEditor.getState().endTxn()} />
        <ColorField label="Outline colour" value={c.behind!.color} onChange={(color) => patch({ behind: { ...c.behind!, color } })} />
      </>}
      {c.type === 'text' && <button className="btn sm" onClick={big}>Big headline style</button>}
    </Section>
  )
}

const LAYOUT_BUTTONS: [LayoutKind, string][] = [
  ['split-left', 'Item left'], ['split-right', 'Item right'], ['split-top', 'Item top'], ['split-bottom', 'Item bottom'],
  ['pip-tl', '↖ Corner'], ['pip-tr', '↗ Corner'], ['pip-bl', '↙ Corner'], ['pip-br', '↘ Corner'], ['full', 'Full screen'],
]

const ScreenSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const d = useEditor((s) => s.dispatch)
  const main = useEditor((s) => mainTrackId(s.project!))
  const layout = c.layout?.owner === c.id ? c.layout : null
  const arrange = (to: Arrange) => {
    const s = useEditor.getState()
    const before = s.project
    s.mutate((p) => arrangeClip(p, c.id, to))
    if (useEditor.getState().project === before) s.toast('info', to === 'front' || to === 'forward' ? 'Nothing is above this item at this time' : 'Nothing is below this item at this time')
  }
  return (
    <>
      <Section title="Layer order">
        {c.trackId !== main && <div className="chips">
          {([['front', 'To front'], ['forward', 'Up one'], ['backward', 'Down one'], ['back', 'To back']] as const).map(([to, label]) => <button key={to} className="chip" onClick={() => arrange(to)}>{label}</button>)}
        </div>}
        <Toggle label="Above captions & text" on={!!c.onTop} onChange={(onTop) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, onTop } : x)) }))} />
        <div className="faint" style={{ fontSize: 11 }}>You can also drag a layer’s name up or down in the timeline. Higher layers cover lower ones.</div>
      </Section>
      {c.trackId !== main && (
        <Section title="Screen layout" actions={layout && <button className="btn sm ghost" onClick={() => d({ action: 'set_layout', target: c.id, layout: null })}>Remove</button>}>
          <div className="chips">{LAYOUT_BUTTONS.map(([k, label]) => <button key={k} className={`chip ${layout?.kind === k ? 'active' : ''}`} onClick={() => d({ action: 'set_layout', target: c.id, layout: k, fill: layout?.fill })}>{label}</button>)}</div>
          {layout && !c.frame && !layout.kind.startsWith('pip') && <Toggle label="Fill the area (crops edges)" on={layout.fill} onChange={(fill) => d({ action: 'set_layout', target: c.id, layout: layout.kind as LayoutKind, fill })} />}
          <div className="faint" style={{ fontSize: 11 }}>Split layouts move the main video to the other half for as long as this item is on screen. Drag it on the preview to fine-tune.</div>
        </Section>
      )}
      {!c.reframe && (
        <Section title="Frame">
          <Select value={c.frame ?? 'none'} options={[{ value: 'none', label: 'No frame' }, { value: 'window', label: 'Screen window' }, { value: 'phone', label: 'Phone' }, { value: 'border', label: 'White border' }, { value: 'card', label: 'Rounded card' }, { value: 'gradient', label: 'Colour border' }, { value: 'glow', label: 'Glow light' }]}
            onChange={(v) => d({ action: 'set_frame', target: c.id, frame: v === 'none' ? null : (v as NonNullable<Clip['frame']>) })} />
        </Section>
      )}
    </>
  )
}

const setBg = (c: Clip, bg: NonNullable<Clip['background']>) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, background: bg } : x)) }))

const TransitionRow: React.FC<{ clip: Clip; edge: 'in' | 'out' }> = ({ clip, edge }) => {
  const d = useEditor((s) => s.dispatch)
  const t = edge === 'in' ? clip.transitionIn : clip.transitionOut
  const clear = () => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === clip.id ? { ...x, [edge === 'in' ? 'transitionIn' : 'transitionOut']: null } : x)) }))
  return (
    <div className="col" style={{ gap: 4 }}>
      <Select label={edge === 'in' ? 'In' : 'Out'} value={t?.type ?? 'none'} options={[{ value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' }, ...(edge === 'in' ? [{ value: 'dissolve', label: 'Cross-dissolve' }] : []), { value: 'zoom', label: 'Zoom + fade' }, { value: 'slide-left', label: 'Slide left' }, { value: 'slide-right', label: 'Slide right' }, { value: 'slide-up', label: 'Slide up' }, { value: 'slide-down', label: 'Slide down' }]}
        onChange={(v) => (v === 'none' ? clear() : d({ action: 'add_transition', target: clip.id, type: v as any, duration: t?.duration ?? 0.5, edge }))} />
      {t && <Slider label="Duration" value={t.duration} min={0.1} max={Math.min(3, clip.duration / 2)} step={0.05} onChange={(v) => d({ action: 'add_transition', target: clip.id, type: t.type, duration: v, edge })} {...txn} unit="s" />}
    </div>
  )
}

const TextSection: React.FC<{ clip: Clip }> = ({ clip: c }) => {
  const tx = c.text!
  const s = tx.style
  const patch = (p: Partial<TextStyle> & { content?: string; animation?: string }) =>
    useEditor.getState().mutate((proj) => ({ ...proj, clips: proj.clips.map((x) => (x.id === c.id ? { ...x, name: (p.content ?? x.text!.content).slice(0, 24), text: { ...x.text!, content: p.content ?? x.text!.content, animation: (p.animation as any) ?? x.text!.animation, style: { ...x.text!.style, ...Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'content' && k !== 'animation')) } } } : x)) }))
  return (
    <Section title="Text">
      <textarea className="textarea" rows={3} value={tx.content} onChange={(e) => patch({ content: e.target.value })} style={{ fontFamily: 'var(--font)' }} />
      <FontPicker value={s.font} onChange={(v) => patch({ font: v })} />
      <Slider label="Size" value={s.size} min={12} max={600} step={1} def={72} onChange={(v) => patch({ size: v })} {...txn} />
      <Slider label="Weight" value={s.weight} min={100} max={900} step={100} def={700} onChange={(v) => patch({ weight: v })} {...txn} />
      <ColorField label="Colour" value={s.color} onChange={(v) => patch({ color: v })} />
      <ColorField label="Outline" value={s.outlineColor} onChange={(v) => patch({ outlineColor: v })} />
      <Slider label="Outline w." value={s.outlineWidth} min={0} max={20} step={0.5} def={4} onChange={(v) => patch({ outlineWidth: v })} {...txn} />
      <Slider label="Shadow" value={s.shadow} min={0} max={20} step={0.5} def={2} onChange={(v) => patch({ shadow: v })} {...txn} />
      <Slider label="Glow" value={s.glow ?? 0} min={0} max={80} step={1} def={0} onChange={(v) => patch({ glow: v })} {...txn} />
      {(s.glow ?? 0) > 0 && <ColorField label="Glow colour" value={s.glowColor ?? '#ffffff'} onChange={(v) => patch({ glowColor: v })} />}
      <Toggle label="Background box" on={s.box} onChange={(v) => patch({ box: v })} />
      {s.box && <><ColorField label="Box colour" value={s.boxColor} onChange={(v) => patch({ boxColor: v })} /><Slider label="Box opacity" value={s.boxOpacity} min={0} max={1} step={0.01} onChange={(v) => patch({ boxOpacity: v })} {...txn} /></>}
      <Select label="Align" value={s.align} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} onChange={(v) => patch({ align: v as any })} />
      <Slider label="Line height" value={s.lineSpacing} min={0.8} max={2} step={0.05} def={1.1} onChange={(v) => patch({ lineSpacing: v })} {...txn} />
      <Toggle label="UPPERCASE" on={s.uppercase} onChange={(v) => patch({ uppercase: v })} />
      <Select label="Animation" value={tx.animation} options={TEXT_ANIMATIONS} onChange={(v) => patch({ animation: v })} />
    </Section>
  )
}

/** Detach a video's sound onto its own track, or let a linked pair move separately. */
function AudioLinkButtons({ clip: c }: { clip: Clip }) {
  const project = useEditor((s) => s.project)!
  const d = useEditor((s) => s.dispatch)
  const canDetach = c.type === 'video' && !hasDetachedAudio(project, c)
  const linked = isLinkedAV(project, c)
  if (!canDetach && !linked) return null
  return (
    <div className="row" style={{ gap: 6 }}>
      {canDetach && <button className="btn sm grow" onClick={() => d({ action: 'detach_audio', target: c.id, linked: false })}>Detach audio</button>}
      {linked && <button className="btn sm grow" onClick={() => d({ action: 'unlink_audio', target: c.id })}>Unlink audio and video</button>}
    </div>
  )
}
