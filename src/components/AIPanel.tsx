// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import type { Clip, MediaAsset } from '@shared/types'
import type { PureCommand } from '@shared/commands'
import { api, type Health } from '../api'
import { useEditor } from '../store/editor'
import { autoReframe, autoEnhanceClip, ensureSfx, detectSilence, makeVertical, removeBackground, replaceBackground, runJobCommand, waitJob, type BackgroundChoice, type FollowSmooth, type FollowSubject } from '../lib/aiJobs'
import { ColorField, FoldCard, Group, Select, Slider, Toggle } from './ui'
import * as Ic from './icons'

type ToolId = 'vertical' | 'background' | 'framing' | 'enhance' | 'silence'
const useOpenTool = create<{ open: ToolId | null }>(() => ({ open: 'vertical' }))
/** Lets other panels send the user straight to one of these tools. */
export const openAiTool = (id: ToolId) => { useOpenTool.setState({ open: id }); useEditor.getState().setWorkspace('ai') }

export const AIPanel: React.FC = () => {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => { api.health().then(setHealth).catch(() => {}) }, [])
  return (
    <>
      <div className="panel-head"><h2>AI tools</h2></div>
      <div className="panel-body"><Tools health={health} /></div>
    </>
  )
}

const Tool: React.FC<Omit<React.ComponentProps<typeof FoldCard>, 'open' | 'onToggle'> & { id: ToolId }> = ({ id, ...card }) => {
  const open = useOpenTool((s) => s.open === id)
  return <FoldCard {...card} open={open} onToggle={() => useOpenTool.setState({ open: open ? null : id })} />
}

const NeedsClip: React.FC<{ clip?: Clip }> = ({ clip }) => (clip ? null : <div className="note">Click a video clip on the timeline first.</div>)

// ───────────────────────── Video tools ─────────────────────────
const BG_PRESETS = ['Professional office with large windows', 'Modern bright studio with soft light', 'Cinematic city street at dusk, bokeh lights', 'Podcast studio with acoustic panels and warm lamps', 'Lush green nature landscape, soft morning light', 'Professional YouTube creator room with LED strips', 'Minimal soft gradient wall']

function useBusy() {
  const [busy, setBusy] = useState<string | null>(null)
  const wrap = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    try { await fn() } catch (e) { const m = (e as Error).message; if (m !== 'Cancelled') useEditor.getState().toast('error', m) }
    setBusy(null)
  }
  return { busy, wrap }
}

const Tools: React.FC<{ health: Health | null }> = ({ health }) => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const media = useEditor((s) => s.media)
  const clip = selection.length === 1 ? project.clips.find((c) => c.id === selection[0]) : undefined
  const videoClip = clip && clip.type === 'video' ? clip : undefined
  const { busy, wrap } = useBusy()
  const f = health?.features

  return (
    <div className="col" style={{ gap: 8 }}>
      <VerticalTool busy={busy} wrap={wrap} faceOk={f?.faceModel !== false} />
      <BackgroundTool clip={videoClip} busy={busy} wrap={wrap} modelOk={f?.segmentationModel !== false} geminiOk={f?.gemini !== false} media={media} />
      <DetectTool clip={videoClip} busy={busy} wrap={wrap} modelOk={f?.detectionModel !== false} faceOk={f?.faceModel !== false} />
      <Tool id="enhance" icon={<Ic.Wand size={15} />} title="Auto-enhance" hint="Fix light and colour" info="Analyses real frames and corrects exposure, white balance, contrast and saturation (skin-tone aware).">
        <NeedsClip clip={videoClip} />
        <button className="btn primary" disabled={!videoClip || !!busy} onClick={() => wrap('enhance', async () => { const r = await autoEnhanceClip(videoClip!.id); useEditor.getState().toast('success', r.notes[0]) })}>{busy === 'enhance' ? 'Analysing…' : 'Enhance this clip'}</button>
      </Tool>
      <SilenceTool busy={busy} wrap={wrap} />
    </div>
  )
}

const FollowControls: React.FC<{ subject: FollowSubject; setSubject: (s: FollowSubject) => void; smooth: FollowSmooth; setSmooth: (s: FollowSmooth) => void; faceOk: boolean }> = ({ subject, setSubject, smooth, setSmooth, faceOk }) => (
  <>
    {!faceOk && <div className="note warn">Face model not installed — run <span className="kbd">npm run setup</span>. Until then the whole person is followed.</div>}
    <Select label="Follow" value={subject} options={[{ value: 'auto', label: 'Face, or person' }, { value: 'face', label: 'Face only' }, { value: 'person', label: 'Whole person' }]} onChange={(v) => setSubject(v as FollowSubject)} />
    <Select label="Camera motion" value={smooth} options={[{ value: 'calm', label: 'Calm' }, { value: 'normal', label: 'Normal' }, { value: 'snappy', label: 'Snappy' }]} onChange={(v) => setSmooth(v as FollowSmooth)} />
  </>
)

const VerticalTool: React.FC<{ busy: string | null; wrap: (l: string, f: () => Promise<unknown>) => void; faceOk: boolean }> = ({ busy, wrap, faceOk }) => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const [platform, setPlatform] = useState<'tiktok' | 'reels' | 'shorts' | 'portrait' | 'square'>('tiktok')
  const [subject, setSubject] = useState<FollowSubject>('auto')
  const [smooth, setSmooth] = useState<FollowSmooth>('normal')
  const [zoom, setZoom] = useState(1)
  const [captions, setCaptions] = useState(true)
  const [scope, setScope] = useState<'all' | 'selected'>('all')
  const selVideo = selection.filter((id) => project.clips.find((c) => c.id === id)?.type === 'video')
  const vids = project.clips.filter((c) => c.type === 'video' && c.mediaId).length
  const landscape = project.settings.width >= project.settings.height
  return (
    <Tool id="vertical" icon={<Ic.Crop size={15} />} title="Vertical short" hint="Landscape → 9:16, follows the face" info="Switches the project to the chosen format, follows the speaker's face on every clip, and lifts the captions out of the app's button zone. One undo step.">
      {!landscape && <div className="note">Your project is already vertical or square. You only need this for wide videos.</div>}
      <Select label="Format" value={platform} options={[{ value: 'tiktok', label: 'TikTok 1080×1920' }, { value: 'reels', label: 'Reels 1080×1920' }, { value: 'shorts', label: 'Shorts 1080×1920' }, { value: 'portrait', label: 'Portrait 4:5' }, { value: 'square', label: 'Square 1:1' }]} onChange={(v) => setPlatform(v as typeof platform)} />
      <Group title="More options">
        <FollowControls subject={subject} setSubject={setSubject} smooth={smooth} setSmooth={setSmooth} faceOk={faceOk} />
        <Slider label="Extra zoom" value={zoom} min={1} max={1.8} step={0.05} def={1} onChange={setZoom} />
        <Select label="Apply to" value={scope} options={[{ value: 'all', label: `All video clips (${vids})` }, { value: 'selected', label: `Selected clips (${selVideo.length})` }]} onChange={(v) => setScope(v as 'all' | 'selected')} />
        <Toggle label="Captions in safe zone" on={captions} onChange={setCaptions} />
      </Group>
      <button className="btn primary" disabled={!!busy || !vids || (scope === 'selected' && !selVideo.length)} onClick={() => wrap('vertical', () => makeVertical({ clipIds: scope === 'selected' ? selVideo : undefined, platform, subject, zoom, smooth, moveCaptions: captions }))}>{busy === 'vertical' ? 'Following the speaker…' : 'Make vertical short'}</button>
    </Tool>
  )
}

const BackgroundTool: React.FC<{ clip?: Clip; busy: string | null; wrap: (l: string, f: () => Promise<unknown>) => void; modelOk: boolean; geminiOk: boolean; media: Record<string, MediaAsset | undefined> }> = ({ clip, busy, wrap, modelOk, geminiOk, media }) => {
  const [kind, setKind] = useState<'solid' | 'gradient' | 'blur' | 'media' | 'ai' | 'transparent'>('blur')
  const [color, setColor] = useState('#12b76a')
  const [from, setFrom] = useState('#1e3a8a'), [to, setTo] = useState('#7c3aed'), [angle, setAngle] = useState(135)
  const [blur, setBlur] = useState(0.7)
  const [mediaId, setMediaId] = useState('')
  const [prompt, setPrompt] = useState(BG_PRESETS[0])
  const imgs = useMemo(() => Object.values(media).filter((m): m is MediaAsset => !!m && (m.kind === 'image' || m.kind === 'video') && !m.parentId && m.id !== clip?.mediaId), [media, clip?.mediaId])
  const choice = (): BackgroundChoice => kind === 'solid' ? { kind, color } : kind === 'gradient' ? { kind, from, to, angle } : kind === 'blur' ? { kind, amount: blur } : kind === 'media' ? { kind, mediaId } : kind === 'ai' ? { kind, prompt } : { kind: 'transparent' }
  return (
    <Tool id="background" icon={<Ic.Layers size={15} />} title="Background" hint="Blur, replace or remove" info="AI video matting that follows the person. It processes only the trimmed part of the clip, and export uses your original footage.">
      <NeedsClip clip={clip} />
      {!modelOk && <div className="note warn">Segmentation model not installed — run <span className="kbd">npm run setup</span>.</div>}
      <div className="label">Change it to</div>
      <div className="chips">{([['blur', 'Blurred'], ['solid', 'Solid'], ['gradient', 'Gradient'], ['media', 'Image / video'], ['ai', 'AI-generated'], ['transparent', 'None']] as const).map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
      {kind === 'blur' && <Slider label="Blur" value={blur} min={0.1} max={1} step={0.01} onChange={setBlur} />}
      {kind === 'solid' && <ColorField label="Colour" value={color} onChange={setColor} />}
      {kind === 'gradient' && <><ColorField label="From" value={from} onChange={setFrom} /><ColorField label="To" value={to} onChange={setTo} /><Slider label="Angle" value={angle} min={0} max={360} step={1} def={135} onChange={setAngle} /></>}
      {kind === 'media' && (imgs.length ? <select className="select" value={mediaId} onChange={(e) => setMediaId(e.target.value)}><option value="">Choose from library…</option>{imgs.map((m) => <option key={m.id} value={m.id}>{m.kind === 'image' ? '🖼' : '🎞'} {m.name}</option>)}</select> : <div className="faint">Import an image or video in Media first.</div>)}
      {kind === 'ai' && <>
        {!geminiOk && <div className="note warn">Needs a Gemini key. Add it in <b>Settings</b> (top bar).</div>}
        <textarea className="textarea" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the background scene…" />
        <div className="chips">{BG_PRESETS.map((p) => <button key={p} className={`chip ${prompt === p ? 'active' : ''}`} onClick={() => setPrompt(p)}>{p.split(',')[0].replace(/ with .*/, '')}</button>)}</div>
        <div className="faint" style={{ fontSize: 11 }}>Only the empty background is generated; your subject comes from the original footage, so identity and appearance are unchanged.</div>
      </>}
      <button className="btn primary" disabled={!clip || !!busy || !modelOk || (kind === 'media' && !mediaId) || (kind === 'ai' && (!geminiOk || prompt.trim().length < 3))} onClick={() => wrap('bgr', () => replaceBackground(clip!.id, choice()))}>{busy === 'bgr' ? 'Working…' : 'Apply background'}</button>
      <div className="row">
        <button className="btn" disabled={!clip || !!busy || !modelOk} onClick={() => wrap('bg', async () => { await removeBackground(clip!.id); useEditor.getState().toast('success', 'Background removed') })}><Ic.Layers size={14} />{busy === 'bg' ? 'Removing…' : clip?.cutout ? 'Re-run removal' : 'Only remove (no new background)'}</button>
        {clip?.cutout && <button className="btn sm ghost" onClick={() => useEditor.getState().dispatch({ action: 'set_cutout', target: clip.id, cutout: null })}>Restore</button>}
      </div>
    </Tool>
  )
}

const DetectTool: React.FC<{ clip?: Clip; busy: string | null; wrap: (l: string, f: () => Promise<unknown>) => void; modelOk: boolean; faceOk: boolean }> = ({ clip, busy, wrap, modelOk, faceOk }) => {
  const [res, setRes] = useState<{ objects: { label: string; category: string; frames: number; confidence: number }[]; subject: { kind: string; coverage: number; outOfFrame: { start: number; end: number }[] }; scenes: number[] } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [subject, setSubject] = useState<FollowSubject>('auto')
  const [smooth, setSmooth] = useState<FollowSmooth>('normal')
  const run = () => wrap('detect', async () => {
    const { job } = await api.ai.detect({ project: useEditor.getState().project!, clipId: clip!.id })
    const done = await waitJob(job)
    if (done.status === 'done') setRes(done.result)
  })
  return (
    <Tool id="framing" icon={<Ic.Target size={15} />} title="Keep in frame" hint="Track the speaker, find people" info="Follows the speaker's face (or the whole person when no face is visible) and pans a smooth crop. For landscape → 9:16 in one click use Vertical short.">
      <NeedsClip clip={clip} />
      {!modelOk && <div className="note warn">Detection model not installed — run <span className="kbd">npm run setup</span>.</div>}
      <button className="btn primary" disabled={!clip || !!busy || !modelOk} onClick={() => wrap('reframe', async () => { await autoReframe(clip!.id, zoom, subject, smooth) })}>{busy === 'reframe' ? 'Tracking…' : 'Keep subject centred'}</button>
      <Group title="More options">
        <FollowControls subject={subject} setSubject={setSubject} smooth={smooth} setSmooth={setSmooth} faceOk={faceOk} />
        <Slider label="Extra zoom" value={zoom} min={1} max={2} step={0.05} def={1} onChange={setZoom} />
      </Group>
      {clip?.reframe && <button className="btn sm ghost" onClick={() => useEditor.getState().dispatch({ action: 'set_reframe', target: clip.id, reframe: null })}>Remove reframing</button>}
      <button className="btn" disabled={!clip || !!busy || !modelOk} onClick={run}><Ic.Target size={14} />{busy === 'detect' ? 'Detecting…' : 'Detect people & objects'}</button>
      {res && (
        <div className="note">
          <div className="chips" style={{ marginBottom: 6 }}>{res.objects.length ? res.objects.slice(0, 10).map((o) => <span key={o.label} className="chip" title={`${o.category} · ${o.frames} sampled frames`}>{o.label} {Math.round(o.confidence * 100)}%</span>) : <span>No objects found.</span>}</div>
          Main subject: <b>{res.subject.kind}</b> visible in {Math.round(res.subject.coverage * 100)}% of frames.
          {res.subject.outOfFrame.length > 0 && <div style={{ color: 'var(--warn)', marginTop: 4 }}>Subject leaves the frame at {res.subject.outOfFrame.map((r) => `${r.start.toFixed(1)}–${r.end.toFixed(1)}s`).join(', ')}.</div>}
          {res.scenes.length > 0 && <div style={{ marginTop: 6 }}>{res.scenes.length} scene change{res.scenes.length > 1 ? 's' : ''} at {res.scenes.map((t) => t.toFixed(1) + 's').join(', ')}
            <div><button className="btn sm" style={{ marginTop: 4 }} onClick={() => { useEditor.getState().beginTxn(); for (const t of res.scenes) useEditor.getState().dispatch({ action: 'split', target: 'all_video', at: t }, { silent: true }); useEditor.getState().endTxn() }}>Split at scene changes</button></div></div>}
        </div>
      )}
    </Tool>
  )
}

const SilenceTool: React.FC<{ busy: string | null; wrap: (l: string, f: () => Promise<unknown>) => void }> = ({ busy, wrap }) => {
  const [min, setMin] = useState(0.6)
  const [db, setDb] = useState(-35)
  const [found, setFound] = useState<{ ranges: { start: number; end: number }[]; totalSeconds: number; count: number } | null>(null)
  const selection = useEditor((s) => s.selection)
  return (
    <Tool id="silence" icon={<Ic.Scissors size={15} />} title="Remove silences" hint="Cut the quiet parts" info="Listens to the selected clips (or all of them) and lists the quiet parts before anything is cut.">
      <Slider label="Min. silence" value={min} min={0.3} max={3} step={0.1} def={0.6} unit="s" onChange={setMin} />
      <Slider label="Threshold" value={db} min={-60} max={-20} step={1} def={-35} unit="dB" onChange={setDb} />
      <button className="btn" disabled={!!busy} onClick={() => wrap('silence', async () => setFound(await detectSilence({ clipIds: selection.length ? selection : undefined, minSilence: min, thresholdDb: db })))}>{busy === 'silence' ? 'Listening…' : 'Find silences'}</button>
      {found && (found.count === 0 ? <div className="faint">No silences found at these settings.</div> : <div className="note">Found <b>{found.count}</b> silent section{found.count > 1 ? 's' : ''} totalling <b>{found.totalSeconds}s</b>. Cuts ripple across all tracks.
        <div className="row" style={{ marginTop: 6 }}><button className="btn sm primary" onClick={() => { useEditor.getState().dispatch({ action: 'cut_ranges', ranges: found.ranges, ripple: true }); setFound(null) }}>Remove them</button>
          <button className="btn sm" onClick={() => { useEditor.getState().seek(found.ranges[0].start) }}>Jump to first</button></div></div>)}
    </Tool>
  )
}
