/**
 * Project templates: a reusable “look” — caption style, colour grade, title / hook, colour layers and sound effects — captured
 * from one project and re-applied to another as ONE undo step. Templates hold editing instructions only (never media bytes),
 * so they are small JSON documents.
 */
import { z } from 'zod'
import type { Clip, MediaAsset, Project } from './types'
import { CaptionStyleSchema, ClipSchema, ColorGradeSchema, newClip, uid } from './types'
import { clipEnd, projectDuration } from './timeline'
import { findSfxMedia, sfxIdOf } from './sfx'
import { platformById } from './formats'

const TemplateClipSchema = z.object({
  kind: z.enum(['title', 'layer', 'fx', 'sfx']),
  /** Where the clip starts: seconds after the start (`from: 'start'`) or before the end of the video. `full` = spans the whole video. */
  from: z.enum(['start', 'end']),
  offset: z.number().min(0),
  full: z.boolean(),
  duration: z.number().min(0.04),
  trackId: z.string(),
  trackName: z.string(),
  trackKind: z.enum(['video', 'audio']),
  /** For sound effects: the library id, re-resolved on apply (media ids differ between machines). */
  sfx: z.string().optional(),
  clip: ClipSchema.nullable(),
})
export type TemplateClip = z.infer<typeof TemplateClipSchema>

export const TemplateSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(80),
  createdAt: z.string(),
  captions: CaptionStyleSchema.nullable(),
  grade: ColorGradeSchema.nullable(),
  clips: z.array(TemplateClipSchema).max(200),
  format: z.string().nullable(),
})
export type Template = z.infer<typeof TemplateSchema>

export interface TemplateParts { captions: boolean; grade: boolean; titles: boolean; layers: boolean; sfx: boolean; format: boolean }
export const ALL_PARTS: TemplateParts = { captions: true, grade: true, titles: true, layers: true, sfx: true, format: true }

const LAYER_TRACKS = new Set(['layer', 'layer2', 'layer3'])
const isMainVideo = (p: Project, c: Clip) => c.type === 'video' && !!c.mediaId && p.tracks.find((t) => t.id === c.trackId)?.kind === 'video' && !LAYER_TRACKS.has(c.trackId) && c.trackId !== 'vfx'

/** Summary of what a project currently contains that a template could capture (for the UI). */
export function describeCapture(p: Project, media: Record<string, MediaAsset | undefined>) {
  const clips = classify(p, media)
  return {
    captions: !!p.captions, grade: p.clips.some((c) => isMainVideo(p, c)), titles: clips.filter((c) => c.kind === 'title').length,
    layers: clips.filter((c) => c.kind === 'layer' || c.kind === 'fx').length, sfx: clips.filter((c) => c.kind === 'sfx').length, format: p.settings.platform,
  }
}

function classify(p: Project, media: Record<string, MediaAsset | undefined>): { kind: TemplateClip['kind']; clip: Clip; sfx?: string }[] {
  const out: { kind: TemplateClip['kind']; clip: Clip; sfx?: string }[] = []
  for (const c of p.clips) {
    if (c.type === 'text' && c.text) out.push({ kind: 'title', clip: c })
    else if (c.type === 'background' && LAYER_TRACKS.has(c.trackId)) out.push({ kind: 'layer', clip: c })
    else if (c.type === 'background' && c.trackId === 'vfx') out.push({ kind: 'fx', clip: c })
    else if (c.type === 'audio' && c.audio.role === 'sfx') { const id = sfxIdOf(c.mediaId ? media[c.mediaId] : undefined); if (id) out.push({ kind: 'sfx', clip: c, sfx: id }) }
  }
  return out
}

export function captureTemplate(p: Project, media: Record<string, MediaAsset | undefined>, name: string, parts: TemplateParts = ALL_PARTS, sourceClipId?: string): Template {
  const total = Math.max(0.1, projectDuration(p))
  const main = (sourceClipId ? p.clips.find((c) => c.id === sourceClipId) : undefined) ?? p.clips.find((c) => isMainVideo(p, c))
  const clips: TemplateClip[] = []
  for (const { kind, clip, sfx } of classify(p, media)) {
    if ((kind === 'title' && !parts.titles) || ((kind === 'layer' || kind === 'fx') && !parts.layers) || (kind === 'sfx' && !parts.sfx)) continue
    const track = p.tracks.find((t) => t.id === clip.trackId)
    const full = clip.start <= 0.05 && clipEnd(clip) >= total - 0.05 && kind === 'layer'
    const fromEnd = !full && clip.start > total / 2 && clipEnd(clip) >= total - 0.5
    clips.push({
      kind, full, from: fromEnd ? 'end' : 'start', offset: fromEnd ? Math.max(0, total - clipEnd(clip)) : clip.start, duration: clip.duration,
      trackId: clip.trackId, trackName: track?.name ?? clip.trackId, trackKind: track?.kind ?? (clip.type === 'audio' ? 'audio' : 'video'), sfx,
      clip: kind === 'sfx' ? null : structuredClone(clip),
    })
  }
  return {
    id: uid('tpl'), name, createdAt: new Date().toISOString(),
    captions: parts.captions && p.captions ? structuredClone(p.captions.style) : null,
    grade: parts.grade && main ? structuredClone(main.grade) : null,
    clips, format: parts.format ? p.settings.platform : null,
  }
}

export interface ApplyOptions { parts?: Partial<TemplateParts>; /** replaces the text of the first title */ titleText?: string }
export interface ApplyReport { project: Project; applied: string[]; skipped: string[] }

/** Applies a template to a project. Pure: returns the new project plus what was applied / skipped (and why). */
export function applyTemplate(p0: Project, tpl: Template, media: Record<string, MediaAsset | undefined>, o: ApplyOptions = {}): ApplyReport {
  const parts = { ...ALL_PARTS, ...o.parts }
  let p = p0
  const applied: string[] = [], skipped: string[] = []

  if (parts.format && tpl.format) {
    const plat = platformById(tpl.format)
    if (plat) { p = { ...p, settings: { ...p.settings, width: plat.width, height: plat.height, fps: plat.fps, platform: plat.id } }; applied.push(`format ${plat.label}`) }
  }
  if (parts.captions && tpl.captions) {
    p = { ...p, captions: p.captions ? { ...p.captions, style: { ...tpl.captions } } : { language: 'en', provider: null, visible: true, cues: [], style: { ...tpl.captions } } }
    applied.push(p.captions!.cues.length ? 'caption style' : 'caption style (used when you generate captions)')
  } else if (parts.captions && !tpl.captions) skipped.push('this template has no caption style')
  if (parts.grade && tpl.grade) {
    const ids = new Set(p.clips.filter((c) => isMainVideo(p, c) || (c.type === 'image' && !LAYER_TRACKS.has(c.trackId))).map((c) => c.id))
    if (ids.size) { p = { ...p, clips: p.clips.map((c) => (ids.has(c.id) ? { ...c, grade: { ...structuredClone(tpl.grade!), lut: c.grade.lut } } : c)) }; applied.push(`colour & light on ${ids.size} clip(s)`) }
    else skipped.push('colour & light (no video clip to grade)')
  }

  const total = Math.max(0.1, projectDuration(p))
  let titleSeen = false
  let n = { title: 0, layer: 0, sfx: 0 }
  for (const t of tpl.clips) {
    if ((t.kind === 'title' && !parts.titles) || ((t.kind === 'layer' || t.kind === 'fx') && !parts.layers) || (t.kind === 'sfx' && !parts.sfx)) continue
    let start = t.full ? 0 : t.from === 'end' ? total - t.offset - t.duration : t.offset
    let duration = t.full ? total : t.duration
    start = Math.max(0, start)
    if (start >= total - 0.05) { skipped.push(`${t.clip?.name ?? t.sfx} (starts after the end of this video)`); continue }
    duration = Math.min(duration, total - start)
    if (duration < 0.1) continue

    // make sure the track exists (same id & kind as in the source project)
    if (!p.tracks.some((x) => x.id === t.trackId)) {
      const track = { id: t.trackId, kind: t.trackKind, name: t.trackName, muted: false, hidden: false, locked: false }
      const top = p.tracks.findIndex((x) => x.id === 'v3')
      const at = t.trackKind === 'video' && LAYER_TRACKS.has(t.trackId) && top >= 0 ? top : p.tracks.length
      p = { ...p, tracks: [...p.tracks.slice(0, at), track, ...p.tracks.slice(at)] }
    }
    let clip: Clip
    if (t.kind === 'sfx') {
      const m = findSfxMedia(media, t.sfx!)
      if (!m) { skipped.push(`sound “${t.sfx}” (library not loaded yet — open the Audio panel once)`); continue }
      const dflt = newClip({ trackId: t.trackId, type: 'audio', name: `SFX · ${t.sfx}`, duration })
      clip = newClip({ trackId: t.trackId, type: 'audio', name: `SFX · ${t.sfx}`, mediaId: m.id, start, duration: Math.min(duration, m.duration), audio: { ...dflt.audio, role: 'sfx', volume: 1 } })
      if (!p.mediaIds.includes(m.id)) p = { ...p, mediaIds: [...p.mediaIds, m.id] }
      n.sfx++
    } else {
      clip = { ...structuredClone(t.clip!), id: uid('clp'), start, duration, group: null }
      if (t.kind === 'title' && !titleSeen) { titleSeen = true; if (o.titleText && clip.text) clip = { ...clip, text: { ...clip.text, content: o.titleText }, name: `Hook · ${o.titleText.slice(0, 20)}` } }
      if (t.kind === 'title') n.title++; else n.layer++
    }
    // drop earlier copies of the same thing at the same place instead of stacking duplicates
    p = { ...p, clips: [...p.clips.filter((c) => !(c.trackId === clip.trackId && c.name === clip.name && Math.abs(c.start - clip.start) < 0.05 && c.type === clip.type)), clip] }
  }
  if (n.title) applied.push(`${n.title} title${n.title > 1 ? 's' : ''}`)
  if (n.layer) applied.push(`${n.layer} colour layer${n.layer > 1 ? 's' : ''} / effects`)
  if (n.sfx) applied.push(`${n.sfx} sound effect${n.sfx > 1 ? 's' : ''}`)
  return { project: p, applied, skipped }
}
