// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { Clip, Cue, Cutout, MediaAsset, Project } from '@shared/types'
import { defaultCaptionStyle } from '@shared/presets'
import { clipEnd, clipsOnTrack, wouldOverlap } from '@shared/timeline'
import type { Command, JobCommand } from '@shared/commands'
import { missingSubjects } from '@shared/behind'
import { api, type JobInfo } from '../api'
import { useEditor } from '../store/editor'
import { uid } from '@shared/types'
import { findSfxMedia } from '@shared/sfx'

const st = () => useEditor.getState()

export function waitJob(job: JobInfo): Promise<JobInfo> {
  return new Promise((resolve) => st().trackJob(job, resolve))
}
async function run<T>(starter: () => Promise<{ job: JobInfo }>): Promise<T> {
  const { job } = await starter()
  const done = await waitJob(job)
  if (done.status === 'cancelled') throw new Error('Cancelled')
  if (done.status !== 'done') throw new Error(done.error ?? 'Job failed')
  return done.result as T
}
const project = () => st().project as Project

// ───────────────── sound-effect library ─────────────────
let sfxReady: Promise<void> | null = null
/** Synthesises (first time only) and loads the built-in SFX library so commands can reference it. */
export function ensureSfx(): Promise<void> {
  sfxReady ??= api.ensureSfx().then((m) => { st().upsertMedia(m) }).catch((e) => { sfxReady = null; throw e })
  return sfxReady
}
let previewAudio: HTMLAudioElement | null = null
export async function previewSfx(id: string) {
  await ensureSfx()
  const m = findSfxMedia(st().media, id)
  if (!m) return
  previewAudio?.pause()
  previewAudio = new Audio(m.url); previewAudio.volume = 0.8
  void previewAudio.play().catch(() => {})
}

// ───────────────── captions ─────────────────
export async function generateCaptions(opts: { language: string; provider: string; clipIds?: string[]; range?: { start: number; end: number }; verbatim?: boolean }) {
  const r = await run<{ language: string; provider: string; timing: 'word' | 'phrase'; cues: Cue[]; note?: string }>(() => api.ai.transcribe({ project: project(), ...opts }))
  const cur = project().captions
  st().mutate((p) => {
    if (opts.range && cur) {
      const keep = cur.cues.filter((c) => c.end <= opts.range!.start || c.start >= opts.range!.end)
      const added = r.cues.filter((c) => c.end > opts.range!.start && c.start < opts.range!.end)
      return { ...p, captions: { ...cur, cues: [...keep, ...added].sort((a, b) => a.start - b.start) } }
    }
    return { ...p, captions: { language: r.language, provider: r.provider, cues: r.cues, visible: true, style: cur?.style ?? defaultCaptionStyle(), wordTiming: r.timing } }
  })
  st().toast('success', `Created ${r.cues.length} caption${r.cues.length === 1 ? '' : 's'}${r.note ? ` — ${r.note}` : ''}`)
  return r
}

// ───────────────── behind me ─────────────────
let cutting: Promise<number> | null = null
/** cut-outs made this session, so undo or switching off and on never repeats the work */
const made = new Map<string, Cutout[]>()
export const forgetCutouts = () => made.clear()
/** Cuts the person out wherever an item is set behind them and no cut-out covers that stretch yet. */
export function cutOutSubjects(): Promise<number> {
  cutting ??= (async () => {
    const needs = missingSubjects(project())
    for (const n of needs) {
      const mediaId = project().clips.find((c) => c.id === n.clipId)?.mediaId
      if (!mediaId) continue
      let cutout = made.get(mediaId)?.find((m) => n.from >= m.from - 0.05 && n.to <= m.to + 0.05)
      if (!cutout) {
        const r = await run<{ cutout: Cutout; media: MediaAsset[] }>(() => api.ai.removeBackground({ project: project(), clipId: n.clipId, range: { from: n.from, to: n.to } }))
        st().upsertMedia(r.media)
        cutout = r.cutout
        made.set(mediaId, [cutout, ...(made.get(mediaId) ?? [])])
      }
      const found = cutout
      // the clip may have been split while the job ran: every piece of the same source inside the range can use it
      st().mutate((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.id === n.clipId || (c.mediaId === mediaId && c.type === 'video' && c.in >= found.from - 0.05 && c.in + c.duration * c.speed <= found.to + 0.05) ? { ...c, subject: found } : c)),
      }), { history: false }) // not an edit of its own: undo must not throw the cut-out away
    }
    return needs.length
  })().finally(() => { cutting = null })
  return cutting
}

// ───────────────── background ─────────────────
export type BackgroundChoice =
  | { kind: 'transparent' }
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; from: string; to: string; angle: number }
  | { kind: 'blur'; amount: number }
  | { kind: 'media'; mediaId: string }
  | { kind: 'ai'; prompt: string }

export async function removeBackground(clipId: string): Promise<Cutout> {
  const clip = project().clips.find((c) => c.id === clipId)
  if (!clip) throw new Error('Clip not found')
  const r = await run<{ cutout: Cutout; media: MediaAsset[] }>(() => api.ai.removeBackground({ project: project(), clipId }))
  st().upsertMedia(r.media)
  st().dispatch({ action: 'set_cutout', target: clipId, cutout: r.cutout })
  return r.cutout
}

/** A video track below `trackId` that is free for [start,end]; creates one if needed. */
function lowerTrackFor(trackId: string, start: number, end: number): string {
  const p = project()
  const idx = p.tracks.findIndex((t) => t.id === trackId)
  for (let i = idx - 1; i >= 0; i--) {
    const t = p.tracks[i]
    if (t.kind === 'video' && !t.locked && !wouldOverlap(p, t.id, start, end - start)) return t.id
  }
  const id = `v${Date.now().toString(36)}`
  st().mutate((pp) => {
    const at = pp.tracks.findIndex((t) => t.id === trackId)
    const tracks = [...pp.tracks]
    tracks.splice(Math.max(0, at), 0, { id, kind: 'video', name: 'Background', muted: false, hidden: false, locked: false })
    return { ...pp, tracks }
  })
  return id
}

export async function replaceBackground(clipId: string, bg: BackgroundChoice) {
  let clip = project().clips.find((c) => c.id === clipId)
  if (!clip) throw new Error('Clip not found')
  const span = clip.duration * clip.speed
  const valid = clip.cutout && clip.in >= clip.cutout.from - 0.05 && clip.in + span <= clip.cutout.to + 0.05
  if (bg.kind !== 'blur' || true) {
    if (!valid) await removeBackground(clipId)
  }
  clip = project().clips.find((c) => c.id === clipId)!
  let aiMedia: MediaAsset | null = null
  if (bg.kind === 'ai') {
    const r = await run<{ media: MediaAsset }>(() => api.ai.background({ prompt: bg.prompt, width: project().settings.width, height: project().settings.height }))
    aiMedia = r.media
    st().upsertMedia(r.media)
  }
  if (bg.kind === 'transparent') { st().toast('success', 'Background removed — the canvas colour shows behind the subject'); return }
  st().beginTxn()
  try {
    const trackId = lowerTrackFor(clip.trackId, clip.start, clipEnd(clip))
    const s = st()
    if (bg.kind === 'solid') s.dispatch({ action: 'add_background', start: clip.start, duration: clip.duration, background: { kind: 'solid', color: bg.color }, trackId })
    else if (bg.kind === 'gradient') s.dispatch({ action: 'add_background', start: clip.start, duration: clip.duration, background: { kind: 'gradient', from: bg.from, to: bg.to, angle: bg.angle }, trackId })
    else if (bg.kind === 'blur') {
      // a blurred, cover-fit copy of the original footage behind the cutout
      const copy: Clip = { ...structuredClone(clip), id: uid('clp'), trackId, name: `${clip.name} (blurred bg)`, cutout: null, blur: bg.amount, group: null, reframe: clip.reframe,
        transform: { ...clip.transform, fit: 'cover', scale: 1, x: 0, y: 0, rotation: 0 }, audio: { ...clip.audio, muted: true }, grade: { ...clip.grade, vignette: 0 } }
      s.mutate((p) => ({ ...p, clips: [...p.clips, copy] }))
    } else {
      const m = bg.kind === 'media' ? st().media[bg.mediaId] : aiMedia
      if (!m) throw new Error('Background media not found')
      const before = new Set(project().clips.map((c) => c.id))
      s.dispatch({ action: 'add_media_clip', mediaId: m.id, trackId, start: clip.start, role: 'other' })
      const added = project().clips.find((c) => !before.has(c.id))
      if (added) {
        s.dispatch({ action: 'set_transform', target: added.id, settings: { fit: 'cover' } })
        s.dispatch({ action: 'set_audio', target: added.id, settings: { muted: true } })
        // fit the background to the subject clip's duration (images stretch, video trims)
        const target = clip.duration
        s.mutate((p) => ({ ...p, clips: p.clips.map((c) => (c.id === added.id ? { ...c, duration: m.kind === 'image' ? target : Math.min(target, m.duration), start: clip!.start } : c)) }))
      }
    }
  } finally { st().endTxn() }
  st().toast('success', 'Background replaced — fine-tune the lighting in the Light tab')
}

// ───────────────── reframe / vertical shorts ─────────────────
export type FollowSubject = 'auto' | 'face' | 'person'
export type FollowSmooth = 'calm' | 'normal' | 'snappy'
type ReframeResult = { reframe: NonNullable<Clip['reframe']>; coverage: number; subject: string; tracked: string; outOfFrame: { start: number; end: number }[] }

/** Runs the tracker for one clip and returns the result without touching the project. */
export const trackClip = (clipId: string, o: { zoom?: number; subject?: FollowSubject; smooth?: FollowSmooth } = {}) =>
  run<ReframeResult>(() => api.ai.reframe({ project: project(), clipId, zoom: o.zoom ?? 1, subject: o.subject ?? 'auto', smooth: o.smooth ?? 'normal' }))

export async function autoReframe(clipId: string, zoom = 1, subject: FollowSubject = 'auto', smooth: FollowSmooth = 'normal') {
  const r = await trackClip(clipId, { zoom, subject, smooth })
  st().dispatch({ action: 'set_reframe', target: clipId, reframe: r.reframe })
  st().toast('success', `${r.subject === 'face' ? 'Face' : 'Subject'} tracked in ${Math.round(r.coverage * 100)}% of sampled frames${r.outOfFrame.length ? ` · left the frame ${r.outOfFrame.length}×` : ''}`)
  return r
}

/**
 * Landscape → vertical short in one go: switches the project to a 9:16 format, follows the speaker's face on every main video
 * clip, and lifts the captions out of the platform's UI zone. All edits land as ONE undo step once tracking has finished.
 */
export async function makeVertical(o: { clipIds?: string[]; platform: 'tiktok' | 'reels' | 'shorts' | 'portrait' | 'square'; subject: FollowSubject; zoom: number; smooth: FollowSmooth; moveCaptions: boolean }) {
  const p0 = project()
  const mainTracks = new Set(p0.tracks.filter((t) => t.kind === 'video' && !['layer', 'layer2', 'layer3', 'vfx'].includes(t.id)).map((t) => t.id))
  const clips = p0.clips.filter((c) => c.type === 'video' && c.mediaId && mainTracks.has(c.trackId) && (o.clipIds?.length ? o.clipIds.includes(c.id) : true))
  if (!clips.length) throw new Error('There is no video clip to reframe')
  const results: [string, ReframeResult][] = []
  for (const [i, c] of clips.entries()) {
    st().toast('info', `Following the speaker · clip ${i + 1} of ${clips.length}`)
    results.push([c.id, await trackClip(c.id, { zoom: o.zoom, subject: o.subject, smooth: o.smooth })])
  }
  const s = st()
  s.beginTxn()
  try {
    s.dispatch({ action: 'set_format', platform: o.platform })
    for (const [id, r] of results) s.dispatch({ action: 'set_reframe', target: id, reframe: r.reframe }, { silent: true })
    if (o.moveCaptions && project().captions) s.dispatch({ action: 'set_caption_style', settings: { positionY: Math.min(project().captions!.style.positionY, 0.74) } }, { silent: true })
  } finally { s.endTxn() }
  const cov = results.reduce((a, [, r]) => a + r.coverage, 0) / results.length
  s.toast('success', `Vertical short ready — ${results[0][1].subject === 'face' ? 'face' : 'subject'} followed in ${Math.round(cov * 100)}% of sampled frames`)
  return { clips: results.length, coverage: cov, subject: results[0][1].subject }
}

export async function detectSilence(opts: { clipIds?: string[]; minSilence: number; thresholdDb: number; pad?: number }) {
  return run<{ ranges: { start: number; end: number }[]; totalSeconds: number; count: number }>(() => api.ai.silence({ project: project(), ...opts }))
}

/** Auto-cut: finds dead air, ripples it out and (optionally) alternates a punch-in zoom between the remaining cuts. One undo step. */
export async function autoCut(opts: { clipIds?: string[]; minSilence: number; thresholdDb: number; pad: number; zoom: number; sfx?: string | null; sfxVolume?: number }) {
  const { sfx, sfxVolume, ...detect } = opts
  const r = await detectSilence(detect)
  if (sfx) await ensureSfx()
  const s = st()
  s.beginTxn()
  try {
    if (r.count) s.dispatch({ action: 'cut_ranges', ranges: r.ranges, ripple: true })
    if (opts.zoom > 1) s.dispatch({ action: 'jump_cut_zoom', target: 'all_video', amount: opts.zoom })
    if (sfx) s.dispatch({ action: 'add_cut_sfx', sound: sfx, volume: sfxVolume })
  } finally { s.endTxn() }
  return r
}

/** Tone/white-balance fields replaced by a reference match (everything else in the grade is kept). */
const MATCH_RESET = { exposure: 0, brightness: 0, contrast: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, gamma: 1, fade: 0, wheels: { lift: { r: 0, g: 0, b: 0 }, gamma: { r: 0, g: 0, b: 0 }, gain: { r: 0, g: 0, b: 0 } } }
export async function matchLookToReference(clipId: string, referenceMediaId: string, strength = 0.8) {
  const r = await run<{ curves: NonNullable<Clip['grade']['curves']>; notes: string[] }>(() => api.ai.matchLook({ project: project(), clipId, referenceMediaId, strength }))
  st().dispatch({ action: 'adjust_color', target: clipId, settings: { ...MATCH_RESET, curves: { master: [], r: r.curves.r, g: r.curves.g, b: r.curves.b }, preset: null } })
  return r
}

export async function autoEnhanceClip(clipId: string) {
  const r = await run<{ grade: Partial<Clip['grade']>; notes: string[] }>(() => api.ai.enhance({ project: project(), clipId }))
  st().dispatch({ action: 'adjust_color', target: clipId, settings: { ...r.grade, preset: null } })
  return r
}

// ───────────────── execute a job command coming from the assistant ─────────────────
export async function runJobCommand(cmd: JobCommand): Promise<string> {
  const s = st()
  const resolveIds = (t: unknown): string[] => {
    const p = project()
    const list = t === undefined ? ['selected'] : Array.isArray(t) ? (t as string[]) : [t as string]
    const ids = new Set<string>()
    for (const x of list) {
      if (x === 'selected') s.selection.forEach((i) => ids.add(i))
      else if (x === 'all' || x === 'all_video') p.clips.filter((c) => c.type === 'video').forEach((c) => ids.add(c.id))
      else ids.add(x)
    }
    return [...ids]
  }
  switch (cmd.action) {
    case 'generate_captions': return `Captions: ${(await generateCaptions({ language: cmd.language ?? 'auto', provider: cmd.provider ?? 'auto', clipIds: cmd.target ? resolveIds(cmd.target) : undefined, verbatim: cmd.verbatim })).cues.length} cues`
    case 'remove_background': await removeBackground(cmd.target); return 'Background removed'
    case 'replace_background': {
      const b = cmd.background
      await replaceBackground(cmd.target, b.kind === 'blur' ? { kind: 'blur', amount: b.amount } : b)
      return 'Background replaced'
    }
    case 'auto_reframe': await autoReframe(cmd.target, cmd.zoom ?? 1, cmd.subject ?? 'auto', cmd.smooth ?? 'normal'); return 'Reframed'
    case 'make_vertical': { const r = await makeVertical({ clipIds: cmd.target ? resolveIds(cmd.target) : undefined, platform: cmd.platform ?? 'tiktok', subject: cmd.subject ?? 'auto', zoom: cmd.zoom ?? 1, smooth: cmd.smooth ?? 'normal', moveCaptions: true }); return `Vertical short: ${r.clips} clip(s) reframed` }
    case 'auto_enhance': for (const id of resolveIds(cmd.target)) await autoEnhanceClip(id); return 'Enhanced'
    case 'match_look': for (const id of resolveIds(cmd.target)) await matchLookToReference(id, cmd.reference, cmd.strength ?? 0.8); return 'Look matched'
    case 'remove_silence': {
      const r = await autoCut({ clipIds: cmd.target ? resolveIds(cmd.target) : undefined, minSilence: cmd.minSilence ?? 0.6, thresholdDb: cmd.thresholdDb ?? -35, pad: cmd.pad ?? 0.12, zoom: cmd.zoom ?? 1, sfx: cmd.sfx })
      return `Removed ${r.count} silent section(s) (${r.totalSeconds}s)`
    }
  }
}
export type { Command }
void clipsOnTrack
