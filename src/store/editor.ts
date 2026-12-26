// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { create } from 'zustand'
import type { ExportRecord, MediaAsset, Project } from '@shared/types'
import { applyCommand, CommandError, isJobCommand, type Command, type CommandContext, type PureCommand } from '@shared/commands'
import { clipById, clipEnd, projectDuration, splitClipAt, wouldOverlap } from '@shared/timeline'
import { syncLayouts } from '@shared/layout'
import { magnetize, mainTrackId, placeOnMain } from '@shared/magnet'
import { pasteClips, pasteEffects } from '@shared/effects'
import type { Clip } from '@shared/types'
import { api, ApiError, type JobInfo } from '../api'
import { playerHandle } from './player'

export type Workspace = 'media' | 'text' | 'captions' | 'color' | 'layers' | 'viral' | 'ai' | 'audio' | 'export'
export interface Toast { id: number; kind: 'info' | 'error' | 'success'; text: string }
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

interface EditorState {
  project: Project | null
  media: Record<string, MediaAsset>
  selection: string[]
  selectedCue: string | null
  /** the automatic “Behind me” cut-out */
  cutting: boolean
  cutError: string | null
  /** captions picked on the preview (they are not clips, so not part of `selection`) */
  captionsPicked: boolean
  /** clip open in the on-preview crop tool */
  cropId: string | null
  playhead: number
  playing: boolean
  pxPerSec: number
  workspace: Workspace
  saveState: SaveState
  /** the stored project changed under us; autosave waits until the user decides */
  conflict: boolean
  past: Project[]
  future: Project[]
  txnBase: Project | null
  toasts: Toast[]
  jobs: Record<string, JobInfo>
  /** render queue (all projects), refreshed by `refreshExports` */
  exports: ExportRecord[]
  loading: boolean
  loadError: string | null
  snap: boolean
  /** main track stays attached: no gaps, starts at 00:00 */
  magnet: boolean
  setMagnet(v: boolean): void
  /** add media at the playhead: on top of the main video when there already is one */
  addAtPlayhead(mediaId: string, at?: number, pos?: { x: number; y: number }): void
  ripple: boolean
  compare: boolean
  ghost: Project | null
  /** show noise reduction / sharpness / clarity / glow in the live preview (heavier on the GPU) */
  fxPreview: boolean
  setFxPreview(v: boolean): void

  load(id: string): Promise<void>
  unload(): void
  ctx(): CommandContext
  dispatch(cmd: PureCommand, opts?: { silent?: boolean }): boolean
  /** apply many pure commands as ONE undo step */
  dispatchMany(cmds: Command[]): { applied: number; errors: string[] }
  mutate(fn: (p: Project) => Project, opts?: { history?: boolean }): void
  beginTxn(): void
  endTxn(): void
  undo(): void
  redo(): void
  select(ids: string[], additive?: boolean): void
  seek(t: number): void
  togglePlay(): void
  setPlaying(p: boolean): void
  setPlayhead(t: number): void
  setZoom(px: number): void
  setWorkspace(w: Workspace): void
  /** open the crop tool for a clip, or for the selected / topmost picture clip at the playhead */
  openCrop(id?: string): void
  closeCrop(): void
  addMedia(m: MediaAsset): void
  upsertMedia(m: MediaAsset | MediaAsset[]): void
  toast(kind: Toast['kind'], text: string): void
  dismissToast(id: number): void
  trackJob(job: JobInfo, onDone?: (j: JobInfo) => void): void
  refreshExports(): Promise<void>
  splitAtPlayhead(): void
  /** copied clips; also the source for “paste effects” */
  clipboard: Clip[]
  copy(): void
  paste(): void
  pasteEffects(): void
  addMarker(): void
  /** set the in or out point at the playhead (null clears both) */
  markInOut(edge: 'in' | 'out' | null): void
  markSaved(): void
  setSaveState(s: SaveState): void
}

let toastId = 1
const HISTORY_LIMIT = 100

export const useEditor = create<EditorState>((set, get) => ({
  project: null, media: {}, selection: [], selectedCue: null, cutting: false, cutError: null, captionsPicked: false, cropId: null, playhead: 0, playing: false, pxPerSec: 8, workspace: 'media',
  saveState: 'saved', conflict: false, past: [], future: [], txnBase: null, toasts: [], jobs: {}, exports: [], loading: false, loadError: null, snap: true, magnet: (() => { try { return localStorage.getItem('virello.magnet') !== 'false' } catch { return true } })(), ripple: false, compare: false, ghost: null, fxPreview: (() => { try { return localStorage.getItem('virello.fxPreview') !== 'false' } catch { return true } })(),

  async load(id) {
    set({ conflict: false, loading: true, loadError: null, project: null, past: [], future: [], selection: [], captionsPicked: false, cropId: null, playhead: 0, playing: false })
    try {
      const { project, media } = await api.getProject(id)
      const packed = get().magnet ? magnetize(project) : project
      if (packed === project) set({ project, media, loading: false, pxPerSec: 8, saveState: 'saved' })
      else {
        set({ project: packed, media, loading: false, pxPerSec: 8, saveState: 'dirty', past: [project] })
        get().toast('info', 'Closed the gaps on the main track — ⌘Z to undo')
      }
    } catch (e) {
      set({ loading: false, loadError: e instanceof Error ? e.message : 'Failed to load project' })
    }
  },
  unload() { set({ project: null, media: {}, past: [], future: [], selection: [], cropId: null, playing: false }) },

  ctx: () => ({ selection: get().selection, playhead: get().playhead, media: get().media }),

  mutate(fn, opts) {
    const { project, past, txnBase } = get()
    if (!project) return
    let next = fn(project)
    if (next === project) return
    // edits inside a transaction (drags, sliders, multi-step tools) are packed once, in endTxn
    if (opts?.history !== false && !txnBase) {
      if (get().magnet) next = magnetize(next, project)
      next = syncLayouts(next, get().media)
    }
    if (opts?.history === false || txnBase) set({ project: next, saveState: 'dirty', future: opts?.history === false ? get().future : [] })
    else set({ project: next, past: [...past, project].slice(-HISTORY_LIMIT), future: [], saveState: 'dirty' })
  },

  dispatch(cmd, opts) {
    const { project } = get()
    if (!project) return false
    try {
      let next = applyCommand(project, cmd, get().ctx())
      // a duplicate on the magnetic track lands right after its original, not at the far end
      const original = cmd.action === 'duplicate' ? project.clips.find((c) => c.id === cmd.target) : undefined
      if (get().magnet && original && original.trackId === mainTrackId(project)) {
        const index = project.clips.filter((c) => c.trackId === original.trackId && c.start <= original.start).length
        next = placeOnMain(next, next.clips[next.clips.length - 1].id, index)
      }
      get().mutate(() => next)
      return true
    } catch (e) {
      if (!opts?.silent) get().toast('error', e instanceof CommandError || e instanceof Error ? e.message : 'Command failed')
      return false
    }
  },

  dispatchMany(cmds) {
    const { project } = get()
    if (!project) return { applied: 0, errors: [] }
    let cur = project
    let applied = 0
    const errors: string[] = []
    for (const c of cmds) {
      if (isJobCommand(c)) continue
      try { cur = applyCommand(cur, c as PureCommand, get().ctx()); applied++ } catch (e) { errors.push(e instanceof Error ? e.message : String(e)) }
    }
    if (cur !== project) get().mutate(() => cur)
    return { applied, errors }
  },

  beginTxn() { const { project, txnBase } = get(); if (project && !txnBase) set({ txnBase: project }) },
  endTxn() {
    const { txnBase, project, past } = get()
    if (!txnBase) return
    if (project && project !== txnBase) set({ project: syncLayouts(get().magnet ? magnetize(project, txnBase) : project, get().media), past: [...past, txnBase].slice(-HISTORY_LIMIT), future: [], txnBase: null })
    else set({ txnBase: null })
  },
  undo() {
    const { past, project, future } = get()
    if (!past.length || !project) return
    set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], saveState: 'dirty' })
  },
  redo() {
    const { past, project, future } = get()
    if (!future.length || !project) return
    set({ project: future[0], future: future.slice(1), past: [...past, project], saveState: 'dirty' })
  },

  select(ids, additive) {
    if (additive) { const cur = new Set(get().selection); ids.forEach((i) => (cur.has(i) ? cur.delete(i) : cur.add(i))); set({ selection: [...cur], captionsPicked: false }) }
    else set({ selection: ids, captionsPicked: false })
  },
  seek(t) {
    const project = get().project
    const fps = project?.settings.fps ?? 30
    const total = project ? projectDuration(project) : 0
    const tt = Math.max(0, Math.min(t, Math.max(0, total)))
    set({ playhead: tt })
    playerHandle.current?.seekTo(Math.round(tt * fps))
  },
  togglePlay() {
    const p = playerHandle.current
    if (!p) return
    if (p.isPlaying()) p.pause(); else p.play()
  },
  setPlaying(playing) { set({ playing }) },
  setPlayhead(t) { set({ playhead: t }) },
  setZoom(px) { set({ pxPerSec: Math.max(8, Math.min(600, px)) }) },
  setWorkspace(w) { set({ workspace: w }) },
  openCrop(id) {
    const { project, selection, playhead } = get()
    if (!project) return
    const picture = project.clips.filter((c) => (c.type === 'video' || c.type === 'image') && c.mediaId && !project.tracks.find((t) => t.id === c.trackId)?.hidden)
    const order = (trackId: string) => project.tracks.findIndex((t) => t.id === trackId)
    const clip = picture.find((c) => c.id === (id ?? (selection.length === 1 ? selection[0] : '')))
      ?? picture.filter((c) => playhead >= c.start && playhead < clipEnd(c)).sort((a, b) => order(b.trackId) - order(a.trackId))[0]
    if (!clip) return get().toast('info', 'Select a video or image clip to crop')
    playerHandle.current?.pause()
    set({ cropId: clip.id, selection: [clip.id] })
  },
  closeCrop() { set({ cropId: null }) },
  setMagnet(magnet) {
    set({ magnet })
    try { localStorage.setItem('virello.magnet', String(magnet)) } catch { /* private mode */ }
    if (magnet) get().mutate((p) => magnetize(p))
  },
  addAtPlayhead(mediaId, at = get().playhead, pos) {
    const { project, media } = get()
    const m = media[mediaId]
    if (!project || !m) return
    if (m.kind === 'lut') return get().toast('info', 'Apply LUTs from the Color panel')
    const main = mainTrackId(project)
    const overlay = m.kind !== 'audio' && project.clips.some((c) => c.trackId === main && c.type === 'video')
    let trackId: string | undefined
    get().beginTxn()
    if (overlay) {
      const duration = m.kind === 'image' ? 5 : Math.max(0.1, m.duration)
      const above = project.tracks.slice(project.tracks.findIndex((t) => t.id === main) + 1).filter((t) => t.kind === 'video' && !t.locked && !t.hidden)
      trackId = above.find((t) => !wouldOverlap(project, t.id, at, duration))?.id
      if (!trackId) {
        const id = `v${Date.now().toString(36)}`
        trackId = id
        get().mutate((p) => ({ ...p, tracks: [...p.tracks, { id, kind: 'video', name: `Video ${p.tracks.filter((t) => t.kind === 'video').length + 1}`, muted: false, hidden: false, locked: false }] }))
      }
    }
    const before = new Set(get().project!.clips.map((c) => c.id))
    get().dispatch({ action: 'add_media_clip', mediaId, trackId, start: at, role: m.kind === 'audio' ? 'music' : undefined })
    const added = get().project!.clips.find((c) => !before.has(c.id))
    // start at half size so the main video stays visible behind it
    // (a transparent video is a full-screen effect, so it keeps its size)
    if (added && overlay && !m.meta?.alpha) get().dispatch({ action: 'set_transform', target: added.id, settings: { scale: 0.5, ...pos } })
    get().endTxn()
    if (added) set({ selection: [added.id] })
  },
  setFxPreview(v) { set({ fxPreview: v }); try { localStorage.setItem('virello.fxPreview', String(v)) } catch { /* private mode */ } },
  addMedia(m) { set({ media: { ...get().media, [m.id]: m } }) },
  upsertMedia(m) { const arr = Array.isArray(m) ? m : [m]; const media = { ...get().media }; arr.forEach((x) => (media[x.id] = x)); set({ media }) },

  toast(kind, text) {
    const id = toastId++
    set({ toasts: [...get().toasts, { id, kind, text }] })
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 7000 : 3500)
  },
  dismissToast(id) { set({ toasts: get().toasts.filter((t) => t.id !== id) }) },

  trackJob(job, onDone) {
    set({ jobs: { ...get().jobs, [job.id]: job } })
    let failures = 0
    const tick = async () => {
      try {
        const j = await api.job(job.id)
        failures = 0
        set({ jobs: { ...get().jobs, [j.id]: j } })
        if (j.status === 'done' || j.status === 'error' || j.status === 'cancelled') {
          if (j.status === 'error') get().toast('error', `${j.label}: ${j.error}`)
          onDone?.(j)
          setTimeout(() => { const jobs = { ...get().jobs }; delete jobs[j.id]; set({ jobs }) }, j.status === 'done' ? 2500 : 6000)
          return
        }
      } catch (e) {
        // whoever is waiting must hear the job is gone, or nothing after it ever starts
        const gone = (why: string) => { const jobs = { ...get().jobs }; delete jobs[job.id]; set({ jobs }); onDone?.({ ...job, status: 'error', error: why }) }
        if (e instanceof ApiError && e.status === 404) return gone('The server restarted while this was running — start it again')
        if (++failures > 8) { get().toast('error', 'Lost connection to the server'); return gone('Lost connection to the server') }
      }
      setTimeout(tick, 600)
    }
    setTimeout(tick, 400)
  },

  async refreshExports() {
    try { set({ exports: await api.exports() }) } catch { /* server briefly unreachable — keep the last list */ }
  },

  splitAtPlayhead() {
    const { project, selection, playhead } = get()
    if (!project) return
    const sel = selection.length ? selection : project.clips.filter((c) => playhead > c.start && playhead < clipEnd(c)).map((c) => c.id)
    const targets = sel.map((id) => clipById(project, id)).filter((c) => c && splitClipAt(c, playhead))
    if (!targets.length) return get().toast('info', 'Move the playhead inside a clip to split it')
    get().dispatch({ action: 'split', target: targets.map((c) => c!.id), at: playhead })
  },

  clipboard: [],
  copy() {
    const { project, selection } = get()
    const clips = project?.clips.filter((c) => selection.includes(c.id)) ?? []
    if (!clips.length) return get().toast('info', 'Select a clip to copy')
    set({ clipboard: structuredClone(clips) })
    get().toast('info', `Copied ${clips.length} clip${clips.length === 1 ? '' : 's'}`)
  },
  paste() {
    const { project, clipboard, playhead } = get()
    if (!project || !clipboard.length) return get().toast('info', 'Nothing to paste yet')
    const { project: next, ids } = pasteClips(project, clipboard, playhead)
    get().mutate(() => next)
    set({ selection: ids.filter((id) => get().project!.clips.some((c) => c.id === id)) })
  },
  pasteEffects() {
    const { project, clipboard, selection } = get()
    if (!project || !clipboard.length || !selection.length) return get().toast('info', 'Copy a clip, then select the clips to give its effects to')
    get().mutate((p) => pasteEffects(p, clipboard[0], selection))
    get().toast('success', 'Effects pasted')
  },
  addMarker() {
    const { playhead } = get()
    get().mutate((p) => ({ ...p, markers: [...(p.markers ?? []).filter((m) => Math.abs(m.t - playhead) > 0.02), { id: `mk_${Date.now().toString(36)}`, t: playhead, label: '' }].sort((a, b) => a.t - b.t) }))
  },
  markInOut(edge) {
    const { project, playhead } = get()
    if (!project) return
    if (!edge) return get().mutate((p) => ({ ...p, inOut: null }))
    const end = projectDuration(project)
    const cur = project.inOut ?? { in: 0, out: end }
    const next = edge === 'in' ? { in: playhead, out: cur.out > playhead ? cur.out : end } : { in: cur.in < playhead ? cur.in : 0, out: playhead }
    if (next.out - next.in > 0.05) get().mutate((p) => ({ ...p, inOut: next }))
  },

  markSaved() { set({ saveState: get().saveState === 'dirty' ? 'dirty' : 'saved' }) },
  setSaveState(s) { set({ saveState: s }) },
}))

export const selectedClips = () => {
  const { project, selection } = useEditor.getState()
  return project ? selection.map((id) => clipById(project, id)).filter(Boolean) : []
}
