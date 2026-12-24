import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { Clip, MediaAsset } from '@shared/types'
import { dryRun, describeCommand, isJobCommand, type Command, type PureCommand } from '@shared/commands'
import { api, type Health } from '../api'
import { useEditor } from '../store/editor'
import { autoReframe, autoEnhanceClip, ensureSfx, detectSilence, makeVertical, removeBackground, replaceBackground, runJobCommand, waitJob, type BackgroundChoice, type FollowSmooth, type FollowSubject } from '../lib/aiJobs'
import { ColorField, Section, Select, Slider, Toggle } from './ui'
import * as Ic from './icons'

interface Msg { role: 'user' | 'ai'; text: string; commands?: Command[]; rejected?: string[]; status?: 'pending' | 'applied' | 'dismissed' | 'running'; results?: string[] }

export const AIPanel: React.FC = () => {
  const [tab, setTab] = useState<'assistant' | 'tools'>('assistant')
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => { api.health().then(setHealth).catch(() => {}) }, [])
  return (
    <>
      <div className="panel-head"><h2>AI tools</h2></div>
      <div className="tabs">{(['assistant', 'tools'] as const).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t === 'assistant' ? 'Assistant' : 'Video tools'}</button>)}</div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column' }}>
        {tab === 'assistant' ? <Assistant health={health} /> : <Tools health={health} />}
      </div>
    </>
  )
}

// ───────────────────────── Assistant ─────────────────────────
const SUGGESTIONS = [
  'Make this video suitable for TikTok', 'Make the colors more cinematic', 'Generate Sinhala captions', 'Remove unnecessary silent sections',
  'Remove the background and add a professional office background', 'Create a professional podcast-style video', 'Make the speaker stay in the center',
]
const Assistant: React.FC<{ health: Health | null }> = ({ health }) => {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])
  useEffect(() => () => { useEditor.setState({ ghost: null }) }, [])

  const send = async (text: string) => {
    text = text.trim()
    if (!text || busy) return
    const s = useEditor.getState()
    setInput(''); setBusy(true)
    setMsgs((m) => [...m, { role: 'user', text }])
    try {
      const history = msgs.map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), text: m.text }))
      const r = await api.ai.assistant({ message: text, project: s.project!, selection: s.selection, playhead: s.playhead, history })
      setMsgs((m) => [...m, { role: 'ai', text: r.message, commands: r.commands, rejected: r.rejected, status: r.commands.length ? 'pending' : undefined }])
    } catch (e) { setMsgs((m) => [...m, { role: 'ai', text: `⚠️ ${(e as Error).message}` }]) }
    setBusy(false)
  }

  const setStatus = (i: number, patch: Partial<Msg>) => setMsgs((m) => m.map((x, k) => (k === i ? { ...x, ...patch } : x)))

  const preview = (i: number) => {
    const s = useEditor.getState()
    if (s.ghost) { useEditor.setState({ ghost: null }); return }
    const cmds = msgs[i].commands!.filter((c) => !isJobCommand(c))
    useEditor.setState({ ghost: dryRun(s.project!, cmds, s.ctx()).project })
  }
  const apply = async (i: number) => {
    const s = useEditor.getState()
    useEditor.setState({ ghost: null })
    const cmds = msgs[i].commands!
    setStatus(i, { status: 'running', results: [] })
    await ensureSfx().catch(() => {}) // sound-effect commands need the built-in library loaded
    const pure = cmds.filter((c) => !isJobCommand(c))
    const res = s.dispatchMany(pure)
    const results = [`Applied ${res.applied} edit${res.applied === 1 ? '' : 's'}${res.errors.length ? ` (${res.errors.length} skipped)` : ''} — Undo reverts them together.`]
    setStatus(i, { results: [...results] })
    for (const c of cmds.filter(isJobCommand)) {
      try { results.push(`✓ ${await runJobCommand(c)}`) } catch (e) { results.push(`✗ ${describeCommand(c, useEditor.getState().project!)}: ${(e as Error).message}`) }
      setStatus(i, { results: [...results] })
    }
    setStatus(i, { status: 'applied', results })
  }

  return (
    <div className="chat" style={{ flex: 1 }}>
      {health && !health.features.gemini && <div className="note warn">The assistant needs a Gemini API key on the server. Add <span className="kbd">GEMINI_API_KEY=…</span> to <span className="kbd">.env</span> and restart <span className="kbd">npm run dev</span>. The key never reaches the browser.</div>}
      {msgs.length === 0 && (
        <>
          <div className="note">Describe what you want. The assistant sees your timeline, sample frames and transcript, and answers with <b>validated edit commands</b> you can preview, apply and undo — it never runs code.</div>
          <div className="chips">{SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
        </>
      )}
      {msgs.map((m, i) => (
        <div key={i} className={`bubble ${m.role}`}>
          {m.text}
          {m.commands && m.commands.length > 0 && (
            <>
              <ul className="cmd-list">{m.commands.map((c, k) => <li key={k} className={isJobCommand(c) ? 'job' : ''}><span>{isJobCommand(c) ? '⏳' : '•'}</span><span>{describeCommand(c, useEditor.getState().project!)}</span></li>)}</ul>
              {m.rejected && m.rejected.length > 0 && <ul className="cmd-list">{m.rejected.map((r, k) => <li key={k} className="bad">✗ Skipped: {r}</li>)}</ul>}
              {m.status === 'pending' && <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm primary" onClick={() => apply(i)}><Ic.Check size={12} />Apply</button>
                <button className="btn sm" onClick={() => preview(i)}>Preview</button>
                <button className="btn sm ghost" onClick={() => { useEditor.setState({ ghost: null }); setStatus(i, { status: 'dismissed' }) }}>Dismiss</button>
              </div>}
              {m.status === 'running' && <div className="faint" style={{ marginTop: 6 }}>Working…</div>}
              {m.results?.map((r, k) => <div key={k} style={{ fontSize: 11.5, marginTop: 4, color: r.startsWith('✗') ? 'var(--err)' : 'var(--text-2)' }}>{r}</div>)}
              {m.status === 'dismissed' && <div className="faint" style={{ marginTop: 6 }}>Dismissed</div>}
            </>
          )}
          {m.rejected && m.rejected.length > 0 && !m.commands?.length && <ul className="cmd-list">{m.rejected.map((r, k) => <li key={k} className="bad">✗ Skipped: {r}</li>)}</ul>}
        </div>
      ))}
      {busy && <div className="bubble ai faint">Thinking…</div>}
      <div ref={end} />
      <div style={{ flex: 1 }} />
      <div className="col" style={{ position: 'sticky', bottom: 0, background: 'var(--bg-1)', paddingTop: 8, gap: 6 }}>
        <textarea className="textarea" rows={3} placeholder="e.g. Make this suitable for TikTok with Sinhala captions…" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }} />
        <div className="row" style={{ justifyContent: 'space-between' }}><span className="faint" style={{ fontSize: 11 }}>Enter to send · ⇧Enter for newline</span><button className="btn primary sm" disabled={busy || !input.trim()} onClick={() => send(input)}><Ic.Sparkle size={13} />Ask</button></div>
      </div>
    </div>
  )
}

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
    <div className="col" style={{ gap: 0 }}>
      <VerticalTool busy={busy} wrap={wrap} faceOk={f?.faceModel !== false} />
      {!videoClip && <div className="note" style={{ marginBottom: 12 }}>Select a video clip on the timeline to use these tools.</div>}
      <BackgroundTool clip={videoClip} busy={busy} wrap={wrap} modelOk={f?.segmentationModel !== false} geminiOk={f?.gemini !== false} media={media} />
      <DetectTool clip={videoClip} busy={busy} wrap={wrap} modelOk={f?.detectionModel !== false} faceOk={f?.faceModel !== false} />
      <Section title="Auto-enhance">
        <div className="faint" style={{ fontSize: 11.5 }}>Analyses real frames and corrects exposure, white balance, contrast and saturation (skin-tone aware).</div>
        <button className="btn" disabled={!videoClip || !!busy} onClick={() => wrap('enhance', async () => { const r = await autoEnhanceClip(videoClip!.id); useEditor.getState().toast('success', r.notes[0]) })}><Ic.Wand size={14} />{busy === 'enhance' ? 'Analysing…' : 'Enhance this clip'}</button>
      </Section>
      <SilenceTool busy={busy} wrap={wrap} />
    </div>
  )
}


const FollowControls: React.FC<{ subject: FollowSubject; setSubject: (s: FollowSubject) => void; smooth: FollowSmooth; setSmooth: (s: FollowSmooth) => void; faceOk: boolean }> = ({ subject, setSubject, smooth, setSmooth, faceOk }) => (
  <>
    {!faceOk && <div className="note warn">Face model not installed — run <span className="kbd">npm run setup</span>. Until then the whole person is followed.</div>}
    <Select label="Follow" value={subject} options={[{ value: 'auto', label: 'Face, else whole person (recommended)' }, { value: 'face', label: 'Face only' }, { value: 'person', label: 'Whole person' }]} onChange={(v) => setSubject(v as FollowSubject)} />
    <Select label="Camera motion" value={smooth} options={[{ value: 'calm', label: 'Calm — slow, steady pans' }, { value: 'normal', label: 'Normal' }, { value: 'snappy', label: 'Snappy — follows quickly' }]} onChange={(v) => setSmooth(v as FollowSmooth)} />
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
    <Section title="Vertical short (9:16)">
      <div className="faint" style={{ fontSize: 11.5 }}>Turns a landscape video into a vertical short: switches the project to the chosen format, follows the speaker's face on every clip, and lifts the captions out of the app's button zone. One undo step.</div>
      <Select label="Format" value={platform} options={[{ value: 'tiktok', label: 'TikTok 1080×1920' }, { value: 'reels', label: 'Instagram Reels 1080×1920' }, { value: 'shorts', label: 'YouTube Shorts 1080×1920' }, { value: 'portrait', label: 'Portrait 4:5 1080×1350' }, { value: 'square', label: 'Square 1080×1080' }]} onChange={(v) => setPlatform(v as typeof platform)} />
      <FollowControls subject={subject} setSubject={setSubject} smooth={smooth} setSmooth={setSmooth} faceOk={faceOk} />
      <Slider label="Extra zoom" value={zoom} min={1} max={1.8} step={0.05} def={1} onChange={setZoom} />
      <Select label="Apply to" value={scope} options={[{ value: 'all', label: `All video clips (${vids})` }, { value: 'selected', label: `Selected clips (${selVideo.length})` }]} onChange={(v) => setScope(v as 'all' | 'selected')} />
      <Toggle label="Move captions to the safe zone" on={captions} onChange={setCaptions} />
      {!landscape && <div className="note">This project is already vertical or square. Footage that is already vertical does not need this — it only helps when the clips are wider than tall.</div>}
      <button className="btn primary" disabled={!!busy || !vids || (scope === 'selected' && !selVideo.length)} onClick={() => wrap('vertical', () => makeVertical({ clipIds: scope === 'selected' ? selVideo : undefined, platform, subject, zoom, smooth, moveCaptions: captions }))}>{busy === 'vertical' ? 'Following the speaker…' : 'Make vertical short'}</button>
    </Section>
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
    <Section title="Background removal studio">
      {!modelOk && <div className="note warn">Segmentation model not installed — run <span className="kbd">npm run setup</span>.</div>}
      <div className="faint" style={{ fontSize: 11.5 }}>Real AI matting (MODNet) with temporal smoothing. Processes the clip’s trimmed range; export composites the original footage with the matte.</div>
      <div className="row">
        <button className="btn" disabled={!clip || !!busy || !modelOk} onClick={() => wrap('bg', async () => { await removeBackground(clip!.id); useEditor.getState().toast('success', 'Background removed') })}><Ic.Layers size={14} />{busy === 'bg' ? 'Removing…' : clip?.cutout ? 'Re-run removal' : 'Remove background'}</button>
        {clip?.cutout && <button className="btn sm ghost" onClick={() => useEditor.getState().dispatch({ action: 'set_cutout', target: clip.id, cutout: null })}>Restore</button>}
      </div>
      <div className="label" style={{ marginTop: 6 }}>Replace with</div>
      <div className="chips">{([['blur', 'Blurred'], ['solid', 'Solid'], ['gradient', 'Gradient'], ['media', 'Image / video'], ['ai', 'AI-generated'], ['transparent', 'None']] as const).map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
      {kind === 'blur' && <Slider label="Blur" value={blur} min={0.1} max={1} step={0.01} onChange={setBlur} />}
      {kind === 'solid' && <ColorField label="Colour" value={color} onChange={setColor} />}
      {kind === 'gradient' && <><ColorField label="From" value={from} onChange={setFrom} /><ColorField label="To" value={to} onChange={setTo} /><Slider label="Angle" value={angle} min={0} max={360} step={1} def={135} onChange={setAngle} /></>}
      {kind === 'media' && (imgs.length ? <select className="select" value={mediaId} onChange={(e) => setMediaId(e.target.value)}><option value="">Choose from library…</option>{imgs.map((m) => <option key={m.id} value={m.id}>{m.kind === 'image' ? '🖼' : '🎞'} {m.name}</option>)}</select> : <div className="faint">Import an image or video in Media first.</div>)}
      {kind === 'ai' && <>
        {!geminiOk && <div className="note warn">Needs <span className="kbd">GEMINI_API_KEY</span> on the server (image model: <span className="kbd">GEMINI_IMAGE_MODEL</span>).</div>}
        <textarea className="textarea" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the background scene…" />
        <div className="chips">{BG_PRESETS.map((p) => <button key={p} className={`chip ${prompt === p ? 'active' : ''}`} onClick={() => setPrompt(p)}>{p.split(',')[0].replace(/ with .*/, '')}</button>)}</div>
        <div className="faint" style={{ fontSize: 11 }}>Only the empty background is generated; your subject comes from the original footage, so identity and appearance are unchanged.</div>
      </>}
      <button className="btn primary" disabled={!clip || !!busy || !modelOk || (kind === 'media' && !mediaId) || (kind === 'ai' && (!geminiOk || prompt.trim().length < 3))} onClick={() => wrap('bgr', () => replaceBackground(clip!.id, choice()))}>{busy === 'bgr' ? 'Working…' : 'Apply background'}</button>
    </Section>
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
    <Section title="Subject detection & framing">
      {!modelOk && <div className="note warn">Detection model not installed — run <span className="kbd">npm run setup</span>.</div>}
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
      <FollowControls subject={subject} setSubject={setSubject} smooth={smooth} setSmooth={setSmooth} faceOk={faceOk} />
      <Slider label="Extra zoom" value={zoom} min={1} max={2} step={0.05} def={1} onChange={setZoom} />
      <button className="btn primary" disabled={!clip || !!busy || !modelOk} onClick={() => wrap('reframe', async () => { await autoReframe(clip!.id, zoom, subject, smooth) })}>{busy === 'reframe' ? 'Tracking…' : 'Auto-reframe: keep subject centred'}</button>
      <div className="faint" style={{ fontSize: 11 }}>Follows the speaker's face (YuNet) — or the whole person (YOLOv10) when no face is visible — and pans a smoothed crop window. For landscape → 9:16 in one click use <b>Vertical short</b> above.</div>
      {clip?.reframe && <button className="btn sm ghost" onClick={() => useEditor.getState().dispatch({ action: 'set_reframe', target: clip.id, reframe: null })}>Remove reframing</button>}
    </Section>
  )
}

const SilenceTool: React.FC<{ busy: string | null; wrap: (l: string, f: () => Promise<unknown>) => void }> = ({ busy, wrap }) => {
  const [min, setMin] = useState(0.6)
  const [db, setDb] = useState(-35)
  const [found, setFound] = useState<{ ranges: { start: number; end: number }[]; totalSeconds: number; count: number } | null>(null)
  const selection = useEditor((s) => s.selection)
  return (
    <Section title="Remove silent sections">
      <Slider label="Min. silence" value={min} min={0.3} max={3} step={0.1} def={0.6} unit="s" onChange={setMin} />
      <Slider label="Threshold" value={db} min={-60} max={-20} step={1} def={-35} unit="dB" onChange={setDb} />
      <button className="btn" disabled={!!busy} onClick={() => wrap('silence', async () => setFound(await detectSilence({ clipIds: selection.length ? selection : undefined, minSilence: min, thresholdDb: db })))}>{busy === 'silence' ? 'Listening…' : 'Find silences'}</button>
      {found && (found.count === 0 ? <div className="faint">No silences found at these settings.</div> : <div className="note">Found <b>{found.count}</b> silent section{found.count > 1 ? 's' : ''} totalling <b>{found.totalSeconds}s</b>. Cuts ripple across all tracks.
        <div className="row" style={{ marginTop: 6 }}><button className="btn sm primary" onClick={() => { useEditor.getState().dispatch({ action: 'cut_ranges', ranges: found.ranges, ripple: true }); setFound(null) }}>Remove them</button>
          <button className="btn sm" onClick={() => { useEditor.getState().seek(found.ranges[0].start) }}>Jump to first</button></div></div>)}
    </Section>
  )
}
void Toggle
