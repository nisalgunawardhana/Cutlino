// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useCallback, useEffect, useState } from 'react'
import type { ExportOptions } from '@shared/types'
import { exportPresetFor, PLATFORMS, platformById } from '@shared/formats'
import { projectDuration } from '@shared/timeline'
import { toSRT, toVTT } from '@shared/captions'
import { pendingBackdrops } from '../lib/autoBackdrop'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { usePref } from '../lib/prefs'
import { Section, Select, Slider, Toggle, fmtDur } from './ui'
import { QueueRow } from './RenderQueue'

type Quality = 'draft' | 'standard' | 'high' | 'custom'

export const ExportPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const toast = useEditor((s) => s.toast)
  const total = projectDuration(project)
  const plat = platformById(project.settings.platform) ?? PLATFORMS.find((p) => p.width === project.settings.width && p.height === project.settings.height)
  const [quality, setQuality] = useState<Quality>('standard')
  const [codec, setCodec] = useState<ExportOptions['codec']>('h264')
  const [bitrate, setBitrate] = useState(12000)
  const [audioBitrate, setAudioBitrate] = useState(192)
  const [burn, setBurn] = useState(true)
  const [fps, setFps] = useState(project.settings.fps)
  const [useRange, setUseRange] = useState(false)
  const [range, setRange] = useState({ start: 0, end: total })
  const [busy, setBusy] = useState(false)
  const [hardware, setHardware] = usePref<boolean>('hardwareEncoding', true)
  const [encoder, setEncoder] = useState<string | null>(null)
  useEffect(() => { api.health().then((h) => setEncoder(h.features.hardwareEncoder)).catch(() => {}) }, [])
  const [loudness, setLoudness] = usePref<number | null>('loudness', null)
  const [extra, setExtra] = useState<Set<string>>(new Set())
  const all = useEditor((st) => st.exports)
  const history = all.filter((e) => e.projectId === project.id)
  const refresh = useCallback(() => useEditor.getState().refreshExports(), [])
  useEffect(() => { refresh() }, [refresh])

  const scale = quality === 'draft' ? 0.5 : 1
  const out = {
    width: Math.max(2, Math.round((project.settings.width * scale) / 2) * 2),
    height: Math.max(2, Math.round((project.settings.height * scale) / 2) * 2),
  }
  const crf = quality === 'draft' ? 28 : quality === 'high' ? 16 : 20

  const start = async () => {
    if (!project.clips.length) return toast('error', 'The timeline is empty')
    setBusy(true)
    try {
      // the platform currently selected plus any extra formats ticked below → one render each, queued one after another
      const targets = [plat?.id ?? null, ...extra].filter((x, i, a) => a.indexOf(x) === i) as (string | null)[]
      let queued = 0
      for (const pid of targets) {
        const p = pid ? platformById(pid)! : null
        const base = exportPresetFor(p?.id ?? 'youtube-hd')
        const w = p ? p.width : project.settings.width, h = p ? p.height : project.settings.height
        const width = Math.max(2, Math.round((w * scale) / 2) * 2), height = Math.max(2, Math.round((h * scale) / 2) * 2)
        const options: ExportOptions = {
          ...base, preset: p?.id ?? 'custom', width, height, fps: p ? (p.id === plat?.id ? fps : p.fps) : fps, codec, container: codec === 'vp9' ? 'webm' : codec === 'prores' ? 'mov' : 'mp4',
          videoBitrate: codec === 'prores' ? 0 : quality === 'custom' ? bitrate : width >= 3840 && quality !== 'draft' ? 35000 : 0, crf, audioBitrate, burnCaptions: burn, hardware: !!encoder && hardware, speed: quality === 'high' ? 'quality' : quality === 'draft' ? 'fast' : 'balanced',
          range: useRange && range.end > range.start ? range : null, loudness, label: `${p?.label ?? 'Custom'} ${width}×${height}`,
        }
        // a snapshot of the project is sent with every render: edit freely while it renders, nothing you change later leaks in
        await api.startExport(project.id, options, project)
        queued++
        await refresh()
      }
      toast('success', queued > 1 ? `${queued} renders queued — they run one after another in the background` : 'Render queued — you can keep editing')
    } catch (e) { toast('error', (e as Error).message) }
    setBusy(false)
  }

  const dl = (name: string, text: string, mime: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
  const tooLong = plat?.maxDuration && total > plat.maxDuration

  return (
    <>
      <div className="panel-head"><h2>Export</h2></div>
      <div className="panel-body">
        <Section title="Publish for">
          <div className="preset-grid">
            {PLATFORMS.map((p) => (
              <button key={p.id} className={`preset ${plat?.id === p.id ? 'active' : ''}`} onClick={() => { useEditor.getState().dispatch({ action: 'set_format', platform: p.id }); setFps(p.fps) }}><b>{p.label}</b><span>{p.width}×{p.height} · {p.aspect}</span></button>
            ))}
          </div>
          {tooLong && <div className="note warn">This video is {fmtDur(total)} — {plat!.label} allows up to {fmtDur(plat!.maxDuration!)}.</div>}
          {plat && <div className="faint" style={{ fontSize: 11 }}>{plat.note}. Changing the format re-fits clips to the new frame; use AI Tools → Auto-reframe to keep a speaker centred.</div>}
        </Section>
        <Section title="Quality">
          <div className="chips">{(['draft', 'standard', 'high', 'custom'] as Quality[]).map((q) => <button key={q} className={`chip ${quality === q ? 'active' : ''}`} onClick={() => setQuality(q)}>{q[0].toUpperCase() + q.slice(1)}</button>)}</div>
          <div className="faint" style={{ fontSize: 11 }}>{out.width}×{out.height} · {quality === 'custom' ? `${bitrate} kbps` : `CRF ${crf}`}{quality === 'draft' ? ' · half resolution, fast' : ''}</div>
          {quality === 'custom' && <Slider label="Video kbps" value={bitrate} min={1000} max={80000} step={500} def={12000} onChange={setBitrate} />}
          <Select label="Codec" value={codec} options={[{ value: 'h264', label: 'H.264 (MP4) — most compatible' }, { value: 'h265', label: 'H.265 / HEVC (MP4) — smaller' }, { value: 'vp9', label: 'VP9 (WebM)' }, { value: 'prores', label: 'ProRes 422 HQ (MOV) — for further editing, very large' }]} onChange={(v) => setCodec(v as ExportOptions['codec'])} />
          {encoder && codec !== 'vp9' && codec !== 'prores' && quality !== 'high' && <Toggle label="Use graphics hardware (faster, easier on the CPU)" on={hardware} onChange={setHardware} />}
          <Select label="Frame rate" value={String(fps)} options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} fps` }))} onChange={(v) => setFps(+v)} />
          <Select label="Loudness" value={loudness === null ? 'off' : String(loudness)} options={[{ value: 'off', label: 'Off — leave the mix as is' }, { value: '-14', label: '−14 LUFS — YouTube / TikTok / Reels' }, { value: '-16', label: '−16 LUFS — podcasts, Apple' }, { value: '-23', label: '−23 LUFS — broadcast (EBU R128)' }]} onChange={(v) => setLoudness(v === 'off' ? null : +v)} />
          {loudness !== null && <div className="faint" style={{ fontSize: 11 }}>Two-pass: the mix is measured first, then given one exact gain so speech, music and sound effects land at {loudness} LUFS without pumping (peaks stay under −1.5 dBTP).</div>}
          <Select label="Audio" value={String(audioBitrate)} options={[{ value: '128', label: '128 kbps' }, { value: '192', label: '192 kbps' }, { value: '256', label: '256 kbps' }, { value: '320', label: '320 kbps' }]} onChange={(v) => setAudioBitrate(+v)} />
          {pendingBackdrops(project).length > 0 && <div className="note warn">The background of {pendingBackdrops(project).length} clip(s) is still being processed. Exporting now leaves those unchanged.</div>}
          <Toggle label="Burn in captions" on={burn} onChange={setBurn} />
          {project.inOut && <button className="btn sm" onClick={() => { setUseRange(true); setRange({ start: +project.inOut!.in.toFixed(2), end: +project.inOut!.out.toFixed(2) }) }}>Use marked in / out ({fmtDur(project.inOut.out - project.inOut.in)})</button>}
          <Toggle label="Export a range only" on={useRange} onChange={(v) => { setUseRange(v); if (v) setRange({ start: 0, end: total }) }} />
          {useRange && <div className="row"><input className="input" type="number" step="0.1" value={range.start} onChange={(e) => setRange({ ...range, start: +e.target.value })} /><span className="faint">→</span><input className="input" type="number" step="0.1" value={range.end} onChange={(e) => setRange({ ...range, end: +e.target.value })} /></div>}
        </Section>
        <Section title="Also render for">
          <div className="chips">
            {PLATFORMS.filter((p) => p.id !== plat?.id).map((p) => (
              <button key={p.id} className={`chip ${extra.has(p.id) ? 'active' : ''}`} onClick={() => setExtra((cur) => { const n = new Set(cur); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n })} title={`${p.width}×${p.height}`}>{p.label}</button>
            ))}
          </div>
          <div className="faint" style={{ fontSize: 11 }}>Tick more formats to queue them all with the same quality settings. Clips are re-fitted to each frame; a clip with <b>Auto-reframe</b> keeps the speaker centred in every shape.</div>
        </Section>
        <button className="btn primary" style={{ width: '100%', justifyContent: 'center', height: 36 }} disabled={busy || !project.clips.length} onClick={start}><Ic />{extra.size ? `Queue ${extra.size + 1} renders` : `Render ${fmtDur(useRange ? range.end - range.start : total)} video`}</button>
        {project.captions && project.captions.cues.length > 0 && (
          <Section title="Subtitle files">
            <div className="row"><button className="btn sm" onClick={() => dl(`${project.name}.srt`, toSRT(project.captions!.cues), 'application/x-subrip')}>Download .srt</button><button className="btn sm" onClick={() => dl(`${project.name}.vtt`, toVTT(project.captions!.cues), 'text/vtt')}>Download .vtt</button></div>
          </Section>
        )}
        <Section title="Render queue">
          {history.length === 0 && <div className="empty">No renders yet. Renders run in the background — you can keep editing, and the top bar shows their progress.</div>}
          {history.map((h) => <QueueRow key={h.id} e={h} />)}
        </Section>
      </div>
    </>
  )
}
const Ic: React.FC = () => <span style={{ fontSize: 14 }}>▶</span>
