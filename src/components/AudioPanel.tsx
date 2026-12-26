// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { AudioMeter } from './AudioMeter'
import { openAiTool } from './AIPanel'
import React, { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import type { AudioProps, Clip } from '@shared/types'
import { api, type Health } from '../api'
import { waitJob } from '../lib/aiJobs'
import { usePref } from '../lib/prefs'
import { useEditor } from '../store/editor'
import { clipEnd } from '@shared/timeline'
import { Check, FoldCard, Group, Select, Slider, fmtDur } from './ui'
import * as Ic from './icons'
import { SfxLibrary } from './SfxPicker'


type CardId = 'clean' | 'music' | 'sfx' | 'voiceover' | 'volume'
const useOpenCard = create<{ open: CardId | null }>(() => ({ open: 'clean' }))
const Card: React.FC<Omit<React.ComponentProps<typeof FoldCard>, 'open' | 'onToggle'> & { id: CardId }> = ({ id, ...card }) => {
  const open = useOpenCard((s) => s.open === id)
  return <FoldCard {...card} open={open} onToggle={() => useOpenCard.setState({ open: open ? null : id })} />
}

// ───────────────────────── voice clean-up lab ─────────────────────────
const NONE: Partial<AudioProps> = { voiceClean: 0, leveler: false, enhanceVoice: false, denoise: false, deHum: false, lowCut: false, gate: false, deClick: false, deEss: false }
type Switch = 'denoise' | 'deHum' | 'lowCut' | 'gate' | 'deClick' | 'enhanceVoice' | 'deEss' | 'leveler'
const SWITCHES: { key: Switch; label: string; hint: string }[] = [
  { key: 'denoise', label: 'Remove hiss', hint: 'Steady noise: fan, air conditioner' },
  { key: 'deHum', label: 'Remove electric hum', hint: 'The low buzz from mains power' },
  { key: 'lowCut', label: 'Remove wind and rumble', hint: 'Wind, traffic, table bumps' },
  { key: 'gate', label: 'Quiet the gaps', hint: 'Lowers noise between words' },
  { key: 'deClick', label: 'Remove clicks and pops', hint: 'Mouth clicks, mic crackle' },
  { key: 'enhanceVoice', label: 'Clear voice', hint: 'EQ and compression for speech' },
  { key: 'deEss', label: 'Soften sharp “S” sounds', hint: 'Takes the edge off S and SH' },
  { key: 'leveler', label: 'Even out volume', hint: 'Quiet and loud parts match' },
]
const CLEAN_PRESETS: { id: string; label: string; note: string; set: Partial<AudioProps> }[] = [
  { id: 'off', label: 'Off', note: 'Original audio', set: NONE },
  { id: 'light', label: 'Light', note: 'Gentle noise cancellation', set: { ...NONE, voiceClean: 0.4 } },
  { id: 'podcast', label: 'Podcast voice', note: 'Noise cancellation, clear voice, even volume', set: { ...NONE, voiceClean: 0.7, leveler: true, enhanceVoice: true, deEss: true } },
  { id: 'noisy', label: 'Noisy room', note: 'Strong noise, hiss, rumble and gap clean-up', set: { ...NONE, voiceClean: 1, denoise: true, lowCut: true, gate: true, leveler: true, enhanceVoice: true } },
]
type PreviewResult = { start: number; duration: number; original: { url: string; lufs: number | null; truePeak: number | null; noiseFloor: number | null }; cleaned: { url: string; lufs: number | null; truePeak: number | null; noiseFloor: number | null } }

const CleanupLab: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const [health, setHealth] = useState<Health | null>(null)
  const [loudness, setLoudness] = usePref<number | null>('loudness', null)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<PreviewResult | null>(null)
  useEffect(() => { api.health().then(setHealth).catch(() => {}) }, [])
  const hasAudio = (c: Clip) => (c.type === 'audio' || c.type === 'video') && !c.audio.muted
  const selected = project.clips.filter((c) => selection.includes(c.id) && hasAudio(c))
  const voices = project.clips.filter((c) => hasAudio(c) && c.audio.role !== 'music' && c.audio.role !== 'sfx')
  const targets = selected.length ? selected : voices
  const a = targets[0]?.audio
  const set = (settings: Partial<AudioProps>) => targets.length && useEditor.getState().dispatch({ action: 'set_audio', target: targets.map((c) => c.id), settings })
  const all = (on: (c: Clip) => boolean) => targets.length > 0 && targets.every(on)
  const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
  const preview = async () => {
    setBusy(true); setRes(null)
    try {
      const s = useEditor.getState()
      const { job } = await api.audio.preview({ project: s.project!, start: s.playhead, duration: 10, loudness })
      const done = await waitJob(job)
      if (done.status !== 'done') throw new Error(done.error ?? 'Preview failed')
      setRes(done.result as PreviewResult)
    } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
    setBusy(false)
  }
  const stat = (v: number | null, unit: string) => (v === null ? '—' : `${v} ${unit}`)
  const noise = all((c) => (c.audio.voiceClean ?? 0) > 0)
  return (
    <Card id="clean" icon={<Ic.Mic size={15} />} title="Clean up voice" hint="Noise cancellation and more" info="Noise cancellation uses RNNoise, a speech denoiser that runs on your computer. Playback in the editor keeps the original sound: use “Hear before / after” to listen. The export includes everything you tick.">
      {health && !health.features.rnnoiseModel && <div className="note warn">Noise cancellation model not installed — run <span className="kbd">npm run setup</span>.</div>}
      {!targets.length ? <div className="note">Add a clip with speech first.</div> : (
        <>
          <div className="faint" style={{ fontSize: 11 }}>Applies to {selected.length ? `the ${selected.length} selected clip${selected.length > 1 ? 's' : ''}` : voices.length === 1 ? 'your speech clip' : `all ${voices.length} speech clips`}.</div>
          <div className="chips">{CLEAN_PRESETS.map((p) => <button key={p.id} className="chip" title={p.note} onClick={() => set(p.set)}>{p.label}</button>)}</div>
          <Check label="Noise cancellation" hint="Removes background noise around your voice" on={noise} mixed={targets.some((c) => (c.audio.voiceClean ?? 0) > 0)} onChange={(v) => set({ voiceClean: v ? 0.8 : 0 })} />
          {noise && <Slider label="Strength" value={a?.voiceClean ?? 0} min={0.05} max={1} step={0.05} def={0.8} onChange={(v) => set({ voiceClean: v })} {...txn} />}
          {SWITCHES.map((x) => <Check key={x.key} label={x.label} hint={x.hint} on={all((c) => !!c.audio[x.key])} mixed={targets.some((c) => !!c.audio[x.key])} onChange={(v) => set({ [x.key]: v })} />)}
        </>
      )}
      <Select label="Final loudness" value={loudness === null ? 'off' : String(loudness)} options={[{ value: 'off', label: 'Off' }, { value: '-14', label: '−14 LUFS (YouTube / TikTok)' }, { value: '-16', label: '−16 LUFS (podcast)' }, { value: '-23', label: '−23 LUFS (broadcast)' }]} onChange={(v) => setLoudness(v === 'off' ? null : +v)} />
      <button className="btn" disabled={busy || !project.clips.length} onClick={preview}>{busy ? 'Rendering preview…' : '▶ Hear before / after (10 s)'}</button>
      {res && (
        <div className="note" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(['original', 'cleaned'] as const).map((k) => (
            <div key={k}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b>{k === 'original' ? 'Before' : 'After'}</b><span className="faint mono" style={{ fontSize: 10.5 }}>{stat(res[k].lufs, 'LUFS')} · peak {stat(res[k].truePeak, 'dB')} · noise floor {stat(res[k].noiseFloor, 'dB')}</span></div>
              <audio controls preload="auto" src={res[k].url} style={{ width: '100%', height: 32 }} />
            </div>
          ))}
          <div className="faint" style={{ fontSize: 11 }}>{res.duration.toFixed(0)} s from {res.start.toFixed(1)} s. A lower (more negative) noise floor means less background noise. “After” includes the final-loudness setting above. The mix is exactly what the export will contain.</div>
        </div>
      )}
    </Card>
  )
}

export const AudioPanel: React.FC = () => {
  const media = useEditor((s) => s.media)
  const project = useEditor((s) => s.project)!
  const toast = useEditor((s) => s.toast)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const rec = useRef<{ mr: MediaRecorder; chunks: BlobPart[]; stream: MediaStream; timer: number; startedAt: number; at: number } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const audios = Object.values(media).filter((m) => m && m.kind === 'audio' && !m.parentId && !m.meta?.sfx)
  const sel = useEditor((s) => s.selection)
  const audioClips = project.clips.filter((c) => c.type === 'audio' || (c.type === 'video' && !c.audio.muted))
  const music = audioClips.filter((c) => c.audio.role === 'music')

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      const mr = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      const at = useEditor.getState().playhead
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        window.clearInterval(rec.current?.timer)
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' })
        const f = new File([blob], `Voiceover ${new Date().toLocaleTimeString().replace(/:/g, '-')}.webm`, { type: blob.type })
        try {
          const res = await api.uploadMedia([f])
          if (res.errors.length) throw new Error(res.errors[0].error)
          useEditor.getState().upsertMedia(res.media)
          useEditor.getState().dispatch({ action: 'add_media_clip', mediaId: res.media[0].id, track: 'audio', start: at, role: 'voice' })
          toast('success', 'Voiceover added to the Voice track')
        } catch (e) { toast('error', `Voiceover upload failed: ${(e as Error).message}`) }
        setRecording(false); rec.current = null
      }
      mr.start()
      const startedAt = Date.now()
      const timer = window.setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 200)
      rec.current = { mr, chunks, stream, timer, startedAt, at }
      setRecording(true); setElapsed(0)
      // play the video while recording so the voiceover can be synced
      useEditor.getState().seek(at); if (!useEditor.getState().playing) useEditor.getState().togglePlay()
    } catch (e) { toast('error', `Microphone unavailable: ${(e as Error).message}`) }
  }
  const stopRec = () => { rec.current?.mr.stop(); if (useEditor.getState().playing) useEditor.getState().togglePlay() }

  const upload = async (files: File[]) => {
    const res = await api.uploadMedia(files).catch((e) => { toast('error', e.message); return null })
    if (!res) return
    useEditor.getState().upsertMedia(res.media)
    res.errors.forEach((e) => toast('error', `${e.name}: ${e.error}`))
    res.media.filter((m) => m.kind === 'audio').forEach((m) => useEditor.getState().dispatch({ action: 'add_media_clip', mediaId: m.id, start: 0, role: 'music', volume: 0.5 }))
  }

  return (
    <>
      <div className="panel-head"><h2>Audio studio</h2></div>
      <div className="panel-body col" style={{ gap: 8 }}>
        <AudioMeter />
        <CleanupLab />
        <Card id="music" icon={<Ic.Music size={15} />} title="Music" hint="Add music, lower it under speech" info="Imported audio goes to the Music track at 50% volume.">
          <button className="btn primary" onClick={() => file.current?.click()}><Ic.Upload size={14} />Import music / SFX</button>
          <input ref={file} type="file" hidden multiple accept="audio/*" onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
          {music.length > 0 && <Check label="Lower music when someone speaks" hint="Auto-duck the music under voices" on={music.every((c) => c.audio.duck)} mixed={music.some((c) => c.audio.duck)} onChange={(v) => useEditor.getState().dispatch({ action: 'set_audio', target: music.map((c) => c.id), settings: { duck: v } })} />}
          {audios.slice(0, 12).map((m) => m && (
            <div key={m.id} className="row" style={{ background: 'var(--bg-3)', border: '1px solid var(--line)', borderRadius: 6, padding: '5px 8px' }}>
              <Ic.Music size={14} /><span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={m.name}>{m.name}</span><span className="faint">{fmtDur(m.duration)}</span>
              <button className="btn sm icon" title="Add as music" onClick={() => useEditor.getState().dispatch({ action: 'add_media_clip', mediaId: m.id, start: 0, role: 'music', volume: 0.5 })}><Ic.Plus size={13} /></button>
            </div>
          ))}
        </Card>
        <Card id="sfx" icon={<Ic.Sparkle size={15} />} title="Sound effects" hint="Whoosh, pop, ding and more" info="Made on your computer by FFmpeg, so there are no downloads or licences. Each one lands on the SFX track at the playhead.">
          <SfxLibrary />
        </Card>
        <Card id="voiceover" icon={<Ic.Mic size={15} />} title="Voiceover" hint={recording ? `Recording… ${elapsed.toFixed(0)}s` : 'Record with your microphone'} info="Records while the timeline plays, then places the take on the Voice track. Use headphones to avoid echo.">
          {!recording ? <button className="btn primary" onClick={startRec}><Ic.Mic size={14} />Record from playhead</button>
            : <button className="btn danger" style={{ borderColor: 'var(--err)', color: 'var(--err)' }} onClick={stopRec}>■ Stop · {elapsed.toFixed(1)}s</button>}
        </Card>
        <Card id="volume" icon={<Ic.Volume size={15} />} title="Volume" hint="Each track and each clip">
          <Mixer />
          <Group title={`Each clip (${audioClips.length})`}>
            {audioClips.length === 0 && <div className="empty">No audible clips yet.</div>}
            {audioClips.map((c) => (
              <div key={c.id} className="row" style={{ gap: 6 }}>
                <button className={`btn sm ${sel.includes(c.id) ? 'active' : ''}`} style={{ flex: 1, justifyContent: 'flex-start', overflow: 'hidden' }} onClick={() => { useEditor.getState().select([c.id]); useEditor.getState().seek(c.start) }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span></button>
                <input type="range" min={0} max={2} step={0.01} value={c.audio.volume} style={{ width: 80 }} onPointerDown={() => useEditor.getState().beginTxn()} onPointerUp={() => useEditor.getState().endTxn()} onChange={(e) => useEditor.getState().dispatch({ action: 'set_audio', target: c.id, settings: { volume: +e.target.value } })} />
                <span className="faint mono" style={{ width: 34, textAlign: 'right', fontSize: 11 }}>{Math.round(c.audio.volume * 100)}%</span>
              </div>
            ))}
            <div className="faint" style={{ fontSize: 11 }}>Total length {fmtDur(project.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0))}</div>
          </Group>
        </Card>
        <button className="btn" onClick={() => openAiTool('silence')}>Remove silent sections →</button>
      </div>
    </>
  )
}

/** One volume control per track. */
const Mixer: React.FC = () => {
  const tracks = useEditor((s) => s.project!.tracks)
  const set = (id: string, volume: number) => useEditor.getState().mutate((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, volume } : t)) }))
  return <>{tracks.filter((t) => !t.id.startsWith('adj')).map((t) => <Slider key={t.id} label={t.name} value={Math.round((t.volume ?? 1) * 100)} min={0} max={200} step={1} def={100} unit="%" onChange={(v) => set(t.id, v / 100)} onStart={() => useEditor.getState().beginTxn()} onEnd={() => useEditor.getState().endTxn()} />)}</>
}
