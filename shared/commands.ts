// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Safe editing-command system.
 *
 * Every mutation of a project — from a toolbar button, a keyboard shortcut or the Gemini
 * assistant — is expressed as one of these validated, declarative commands and applied by the
 * pure reducer `applyCommand`. The AI never executes code: its output is parsed against
 * `CommandSchema`, bounds-checked here, previewed, and only then applied.
 */
import { z } from 'zod'
import { normalizeCrop } from './crop'
import { applyLayout, clearLayout, LAYOUTS, type LayoutKind } from './layout'
import { FRAME_STYLES } from './frame'
import type { CaptionStyle } from './types'
import { mainTrackId } from './magnet'
import { TITLE_IDS, behindObject, heroTitle, packExtras, presenterLayout, removeHero, screenGlow } from './viral'
import type { Clip, Cue, MediaAsset, Project, TextStyle, Word } from './types'
import {
  BackgroundSpecSchema, BlendModeSchema, CaptionStyleSchema, ColorGradeSchema, CutoutSchema, AudioPropsSchema, ReframeSchema,
  TextAnimationSchema, TextStyleSchema, TransformSchema, TransitionSchema, defaultTextStyle, newClip, uid, defaultGrade,
  BackdropSchema, ChromaSchema, MaskSchema, RegionSchema, KEY_PROPS, defaultBackdrop,
} from './types'
import { clipEnd, clipById, findFreeStart, projectDuration, shiftReframe, splitClipAt, wouldOverlap, EPS, hasDetachedAudio, isLinkedAV } from './timeline'
import { COLOR_PRESETS, CAPTION_PRESETS, LIGHTING_PRESETS, FONT_FAMILIES } from './presets'
import { platformById } from './formats'
import { HOOK_TEMPLATES, hookTemplateById, stylePackById } from './hooks'
import { findSfxMedia, sfxById } from './sfx'
import { fitFontSize } from './textfit'
import { baseValue, shiftKeys, SPEED_RAMPS, type SpeedRampId } from './effects'
import { layerPresetById } from './layers'
import { cueWords } from './captions'
import { detectFillers, pickKeywords, planEmojis, wordRanges } from './transcript'

const Target = z.union([z.string(), z.array(z.string())])
const Range = z.object({ start: z.number().min(0), end: z.number().min(0) })
const LayerSettings = z.object({
  from: z.string().max(32).optional(), to: z.string().max(32).optional(), angle: z.number().min(0).max(360).optional(),
  fromAlpha: z.number().min(0).max(1).optional(), toAlpha: z.number().min(0).max(1).optional(), stop: z.number().min(0.02).max(1).optional(),
  shape: z.enum(['linear', 'radial']).optional(), cx: z.number().min(0).max(1).optional(), cy: z.number().min(0).max(1).optional(), radius: z.number().min(0.05).max(2).optional(),
  blend: BlendModeSchema.optional(), opacity: z.number().min(0).max(1).optional(),
})


const GradePatch = ColorGradeSchema.partial()
const TransformPatch = TransformSchema.partial().extend({ crop: TransformSchema.shape.crop.partial().optional() })

// ── pure actions (reducer) ──
export const PureCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('adjust_color'), target: Target, settings: GradePatch }),
  z.object({ action: z.literal('apply_preset'), target: Target, preset: z.string(), intensity: z.number().min(0).max(1).optional() }),
  z.object({ action: z.literal('apply_lighting'), target: Target, preset: z.string(), intensity: z.number().min(0).max(1).optional() }),
  z.object({ action: z.literal('reset_color'), target: Target }),
  z.object({ action: z.literal('set_transform'), target: Target, settings: TransformPatch }),
  z.object({ action: z.literal('set_layout'), target: z.string(), layout: z.enum(LAYOUTS).nullable(), fill: z.boolean().optional() }),
  z.object({ action: z.literal('set_frame'), target: Target, frame: z.enum(FRAME_STYLES).nullable() }),
  z.object({ action: z.literal('set_speed'), target: Target, speed: z.number().min(0.25).max(4) }),
  z.object({ action: z.literal('set_audio'), target: Target, settings: AudioPropsSchema.partial() }),
  z.object({ action: z.literal('split'), target: Target, at: z.number().min(0) }),
  z.object({ action: z.literal('trim'), target: Target, start: z.number().min(0).optional(), end: z.number().min(0).optional() }),
  z.object({ action: z.literal('move'), target: z.string(), start: z.number().min(0), trackId: z.string().optional() }),
  z.object({ action: z.literal('delete'), target: Target, ripple: z.boolean().optional() }),
  z.object({ action: z.literal('duplicate'), target: z.string() }),
  /** `linked` false leaves the video and its sound free to be moved separately (default: they move together) */
  z.object({ action: z.literal('detach_audio'), target: z.string(), linked: z.boolean().optional() }),
  z.object({ action: z.literal('unlink_audio'), target: z.string() }),
  z.object({
    action: z.literal('add_text'), content: z.string().min(1).max(500), start: z.number().min(0), duration: z.number().min(0.2).max(3600),
    style: TextStyleSchema.partial().optional(), x: z.number().min(-1).max(1).optional(), y: z.number().min(-1).max(1).optional(),
    animation: TextAnimationSchema.optional(),
  }),
  z.object({ action: z.literal('add_background'), start: z.number().min(0), duration: z.number().min(0.2), background: BackgroundSpecSchema, trackId: z.string().optional() }),
  z.object({ action: z.literal('add_media_clip'), mediaId: z.string(), track: z.enum(['video', 'audio']).optional(), trackId: z.string().optional(), start: z.number().min(0).optional(), role: z.enum(['voice', 'music', 'sfx', 'other']).optional(), volume: z.number().min(0).max(4).optional() }),
  z.object({ action: z.literal('add_transition'), target: Target, type: TransitionSchema.shape.type, duration: z.number().min(0.1).max(3), edge: z.enum(['in', 'out']) }),
  z.object({ action: z.literal('set_format'), platform: z.string().optional(), width: z.number().int().min(64).max(7680).optional(), height: z.number().int().min(64).max(4320).optional(), fps: z.number().min(1).max(120).optional() }),
  z.object({ action: z.literal('cut_ranges'), ranges: z.array(Range).min(1).max(500), ripple: z.boolean().optional() }),
  z.object({ action: z.literal('keep_ranges'), ranges: z.array(Range).min(1).max(500) }),
  z.object({ action: z.literal('set_caption_style'), preset: z.string().optional(), settings: CaptionStyleSchema.partial().optional() }),
  z.object({ action: z.literal('set_reframe'), target: Target, reframe: ReframeSchema.nullable() }),
  z.object({ action: z.literal('set_cutout'), target: z.string(), cutout: CutoutSchema.nullable() }),
  z.object({ action: z.literal('set_blur'), target: Target, blur: z.number().min(0).max(1) }),
  // ── animation, keying, masks, backgrounds ──
  z.object({ action: z.literal('set_keyframe'), target: z.string(), prop: z.enum(KEY_PROPS), at: z.number().min(0), value: z.number().min(-4).max(10).optional(), ease: z.boolean().optional() }),
  z.object({ action: z.literal('remove_keyframe'), target: z.string(), prop: z.enum(KEY_PROPS), at: z.number().min(0).optional() }),
  z.object({ action: z.literal('set_chroma'), target: Target, chroma: ChromaSchema.nullable() }),
  z.object({ action: z.literal('set_mask'), target: Target, mask: MaskSchema.nullable() }),
  z.object({ action: z.literal('set_backdrop'), target: Target, settings: BackdropSchema.partial().nullable() }),
  z.object({ action: z.literal('add_adjustment'), start: z.number().min(0), duration: z.number().min(0.2), region: RegionSchema.optional(), blur: z.number().min(0).max(1).optional() }),
  z.object({ action: z.literal('set_region'), target: z.string(), settings: RegionSchema.partial() }),
  z.object({ action: z.literal('speed_ramp'), target: z.string(), preset: z.enum(Object.keys(SPEED_RAMPS) as [SpeedRampId, ...SpeedRampId[]]) }),
  z.object({ action: z.literal('insert_freeze'), target: z.string(), at: z.number().min(0), mediaId: z.string(), duration: z.number().min(0.2).max(30).optional() }),
  // ── colour / gradient layers ──
  z.object({ action: z.literal('add_layer'), preset: z.string().optional(), settings: LayerSettings.optional(), start: z.number().min(0).optional(), duration: z.number().min(0.2).optional() }),
  z.object({ action: z.literal('set_layer'), target: z.string(), settings: LayerSettings }),
  // ── short-form hooks & pacing ──
  z.object({ action: z.literal('add_hook'), text: z.string().min(1).max(200), template: z.string().optional(), start: z.number().min(0).optional(), duration: z.number().min(0.8).max(8).optional(), punchIn: z.number().min(1).max(1.5).optional(), flash: z.boolean().optional(), sfx: z.string().optional(), color: z.string().max(32).optional() }),
  z.object({ action: z.literal('add_teaser'), from: z.number().min(0), duration: z.number().min(0.8).max(10), flash: z.boolean().optional(), sfx: z.string().optional() }),
  z.object({ action: z.literal('add_sfx'), sound: z.string(), at: z.number().min(0), volume: z.number().min(0).max(2).optional() }),
  z.object({ action: z.literal('add_cut_sfx'), sound: z.string().optional(), volume: z.number().min(0).max(2).optional(), minGap: z.number().min(0.2).max(3).optional() }),
  z.object({ action: z.literal('jump_cut_zoom'), target: Target.optional(), amount: z.number().min(1).max(1.5).optional() }),
  z.object({ action: z.literal('remove_fillers'), soft: z.boolean().optional(), words: z.array(z.string().max(40)).max(30).optional(), pad: z.number().min(0).max(0.3).optional() }),
  z.object({ action: z.literal('delete_words'), words: z.array(z.object({ cue: z.string(), from: z.number().int().min(0), to: z.number().int().min(0) })).min(1).max(300), pad: z.number().min(0).max(0.3).optional() }),
  z.object({ action: z.literal('highlight_keywords'), perCue: z.number().int().min(1).max(3).optional(), keywords: z.array(z.string().max(40)).max(60).optional(), color: z.string().max(32).optional(), scale: z.number().min(1).max(1.6).optional(), clear: z.boolean().optional() }),
  z.object({ action: z.literal('mark_word'), cue: z.string(), index: z.number().int().min(0), key: z.boolean() }),
  z.object({ action: z.literal('add_emojis'), density: z.number().min(0.1).max(1).optional(), clear: z.boolean().optional() }),
  z.object({ action: z.literal('set_cue_emoji'), cue: z.string(), emoji: z.string().max(16).nullable() }),
  z.object({ action: z.literal('apply_style_pack'), pack: z.string(), target: Target.optional(), color: z.boolean().optional(), light: z.boolean().optional(), captions: z.boolean().optional(), hook: z.boolean().optional(), hookText: z.string().min(1).max(200).optional(), sfx: z.boolean().optional(), format: z.boolean().optional(), captionsBehind: z.boolean().optional(), titleBehind: z.boolean().optional(), blur: z.boolean().optional() }),
  z.object({ action: z.literal('add_hero_title'), text: z.string().min(1).max(60), style: z.enum(TITLE_IDS), start: z.number().min(0).optional(), duration: z.number().min(0.5).max(60).optional(), behind: z.enum(['person', 'object', 'none']).optional(), color: z.string().max(32).optional() }),
  z.object({ action: z.literal('add_screen_glow'), start: z.number().min(0).optional(), duration: z.number().min(0.5).max(3600).optional() }),
  z.object({ action: z.literal('presenter_layout'), target: z.string() }),
])
export type PureCommand = z.infer<typeof PureCommandSchema>

// ── job actions (need the backend; executed by the UI via API after validation) ──
export const JobCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('generate_captions'), target: Target.optional(), language: z.enum(['auto', 'en', 'si', 'mixed']).optional(), provider: z.string().optional(), verbatim: z.boolean().optional() }),
  z.object({ action: z.literal('remove_background'), target: z.string() }),
  z.object({
    action: z.literal('replace_background'), target: z.string(),
    background: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('solid'), color: z.string() }),
      z.object({ kind: z.literal('gradient'), from: z.string(), to: z.string(), angle: z.number() }),
      z.object({ kind: z.literal('blur'), amount: z.number().min(0).max(1) }),
      z.object({ kind: z.literal('media'), mediaId: z.string() }),
      z.object({ kind: z.literal('ai'), prompt: z.string().min(3).max(600) }),
    ]),
  }),
  z.object({ action: z.literal('auto_reframe'), target: z.string(), aspect: z.string().optional(), zoom: z.number().min(1).max(4).optional(), subject: z.enum(['auto', 'face', 'person']).optional(), smooth: z.enum(['calm', 'normal', 'snappy']).optional() }),
  z.object({ action: z.literal('make_vertical'), target: Target.optional(), platform: z.enum(['tiktok', 'reels', 'shorts', 'portrait', 'square']).optional(), subject: z.enum(['auto', 'face', 'person']).optional(), zoom: z.number().min(1).max(2).optional(), smooth: z.enum(['calm', 'normal', 'snappy']).optional() }),
  z.object({ action: z.literal('auto_enhance'), target: Target }),
  z.object({ action: z.literal('match_look'), target: Target, reference: z.string(), strength: z.number().min(0).max(1).optional() }),
  z.object({ action: z.literal('remove_silence'), target: Target.optional(), minSilence: z.number().min(0.2).max(5).optional(), thresholdDb: z.number().min(-70).max(-10).optional(), pad: z.number().min(0).max(0.5).optional(), zoom: z.number().min(1).max(1.5).optional(), sfx: z.string().optional() }),
])
export type JobCommand = z.infer<typeof JobCommandSchema>

export const CommandSchema = z.union([PureCommandSchema, JobCommandSchema])
export type Command = PureCommand | JobCommand

const JOB_ACTIONS = new Set(['generate_captions', 'remove_background', 'replace_background', 'auto_reframe', 'make_vertical', 'auto_enhance', 'match_look', 'remove_silence'])
export const isJobCommand = (c: Command): c is JobCommand => JOB_ACTIONS.has(c.action)

export const AssistantResponseSchema = z.object({
  message: z.string(),
  commands: z.array(z.unknown()).max(40),
})

// ───────────────────────── context ─────────────────────────
export interface CommandContext {
  selection?: string[]
  playhead?: number
  media?: Record<string, MediaAsset | undefined>
}

export class CommandError extends Error {}

export function resolveTargets(p: Project, target: string | string[] | undefined, ctx: CommandContext = {}): Clip[] {
  const sel = ctx.selection ?? []
  const list = target === undefined ? ['selected'] : Array.isArray(target) ? target : [target]
  const out = new Map<string, Clip>()
  for (const t of list) {
    if (t === 'selected') sel.forEach((id) => { const c = clipById(p, id); if (c) out.set(c.id, c) })
    else if (t === 'all') p.clips.forEach((c) => out.set(c.id, c))
    else if (t === 'all_video') p.clips.filter((c) => c.type === 'video' || c.type === 'image').forEach((c) => out.set(c.id, c))
    else if (t === 'all_audio') p.clips.filter((c) => c.type === 'audio' || (c.type === 'video' && !c.audio.muted)).forEach((c) => out.set(c.id, c))
    else if (t === 'all_text') p.clips.filter((c) => c.type === 'text').forEach((c) => out.set(c.id, c))
    else {
      const c = clipById(p, t)
      if (!c) throw new CommandError(`Unknown clip "${t}"`)
      out.set(c.id, c)
    }
  }
  return [...out.values()]
}

// ───────────────────────── helpers ─────────────────────────
const mapClips = (p: Project, ids: Set<string>, fn: (c: Clip) => Clip): Project => ({ ...p, clips: p.clips.map((c) => (ids.has(c.id) ? fn(c) : c)) })
const touch = (p: Project): Project => p // updatedAt set by store on save

export const mixGrade = (base: ReturnType<typeof defaultGrade>, patch: Partial<ReturnType<typeof defaultGrade>>, intensity = 1) => {
  const out = structuredClone(base)
  const dflt = defaultGrade()
  for (const [k, v] of Object.entries(patch)) {
    const key = k as keyof typeof out
    const dv = dflt[key]
    if (typeof v === 'number' && typeof dv === 'number') {
      ;(out as Record<string, unknown>)[k] = dv + (v - dv) * intensity
    } else if (k === 'wheels' && v && typeof v === 'object') {
      const w = v as typeof out.wheels
      for (const wheel of ['lift', 'gamma', 'gain'] as const) for (const ch of ['r', 'g', 'b'] as const) out.wheels[wheel][ch] = w[wheel][ch] * intensity
    } else (out as Record<string, unknown>)[k] = v
  }
  return out
}

function ensureTrack(p: Project, kind: 'video' | 'audio', preferred?: string): { p: Project; trackId: string } {
  if (preferred && p.tracks.some((t) => t.id === preferred)) return { p, trackId: preferred }
  const t = p.tracks.find((x) => x.kind === kind)
  if (t) return { p, trackId: t.id }
  const id = uid(kind === 'video' ? 'v' : 'a')
  return { p: { ...p, tracks: [...p.tracks, { id, kind, name: kind === 'video' ? 'Video' : 'Audio', muted: false, hidden: false, locked: false }] }, trackId: id }
}

function mergeRanges(ranges: { start: number; end: number }[]) {
  const r = ranges.filter((x) => x.end - x.start > 0.01).map((x) => ({ ...x })).sort((a, b) => a.start - b.start)
  const out: typeof r = []
  for (const x of r) {
    const last = out[out.length - 1]
    if (last && x.start <= last.end + 0.001) last.end = Math.max(last.end, x.end)
    else out.push(x)
  }
  return out
}

/** A tiny fade on both sides of a cut hides the click a hard audio splice makes. */
const DECLICK = 0.012
/** A cut never leaves a shorter piece than this behind: it only flashes for a frame, and under 0.04 s the project can't be saved. */
const MIN_PIECE = 0.1
/** Widens [a,b] to the clip edge wherever the cut would otherwise leave a sliver. */
function swallowSlivers(clips: Clip[], a: number, b: number): [number, number] {
  for (let moved = true; moved;) {
    moved = false
    for (const c of clips) {
      const s = c.start, e = clipEnd(c)
      if (a > s && a < e && a - s < MIN_PIECE) { a = s; moved = true }
      if (b > s && b < e && e - b < MIN_PIECE) { b = e; moved = true }
    }
  }
  return [a, b]
}

function cutRange(p: Project, from: number, to: number, ripple: boolean, trimText = false): Project {
  const [a, b] = swallowSlivers(p.clips, from, to)
  const len = b - a
  const clips: Clip[] = []
  const fadeOut = (c: Clip): Clip => (c.type === 'video' || c.type === 'audio' ? { ...c, audio: { ...c.audio, fadeOut: Math.max(c.audio.fadeOut, DECLICK) } } : c)
  const fadeIn = (c: Clip): Clip => (c.type === 'video' || c.type === 'audio' ? { ...c, audio: { ...c.audio, fadeIn: Math.max(c.audio.fadeIn, DECLICK) } } : c)
  for (const c of p.clips) {
    const s = c.start, e = clipEnd(c)
    if (e <= a + EPS) { clips.push(c); continue }
    if (s >= b - EPS) { clips.push(ripple ? { ...c, start: Math.max(a, s - len) } : c); continue }
    if (s >= a - EPS && e <= b + EPS) continue // fully inside → removed
    if (s < a && e > b) {
      const left: Clip = fadeOut({ ...c, duration: a - s, transitionOut: null })
      const right: Clip = fadeIn({ ...shiftKeys(c, b - s), id: uid('clp'), start: ripple ? a : b, in: c.in + (b - s) * c.speed, duration: e - b, transitionIn: null })
      if (c.reframe) right.reframe = shiftReframe(c.reframe, (b - s) * c.speed)
      clips.push(left, right)
    } else if (s < a) clips.push(fadeOut({ ...c, duration: a - s, transitionOut: null }))
    else {
      const right: Clip = fadeIn({ ...shiftKeys(c, b - s), start: ripple ? a : b, in: c.in + (b - s) * c.speed, duration: e - b, transitionIn: null })
      if (c.reframe) right.reframe = shiftReframe(c.reframe, (b - s) * c.speed)
      clips.push(right)
    }
  }
  const trimCaptions = (captions: NonNullable<Project['captions']>) => {
    const cues: Cue[] = []
    const shiftW = (w: Word): Word => (w.start >= b - EPS && ripple ? { ...w, start: w.start - len, end: w.end - len } : w)
    for (const q of captions.cues) {
      if (q.end <= a) cues.push(q)
      else if (q.start >= b) cues.push(ripple ? shiftCue(q, -len) : q)
      else if (q.start >= a && q.end <= b) continue
      else if (trimText) {
        // text-aware cut: drop the words that fall inside [a,b] and rebuild the cue from what is left
        const kept = cueWords(q).filter((w) => { const m = (w.start + w.end) / 2; return m < a || m >= b }).map(shiftW)
        if (!kept.length) continue
        const start = q.start < a ? q.start : kept[0].start
        const end = q.end > b ? (ripple ? q.end - len : q.end) : Math.min(q.end, a)
        cues.push({ ...q, start, end: Math.max(end, kept[kept.length - 1].end), text: kept.map((w) => w.text).join(' '), words: kept })
      }
      else if (q.start < a && q.end > b) cues.push({ ...q, end: q.end - len, words: q.words?.filter((w) => w.end <= a || w.start >= b).map((w) => (w.start >= b ? { ...w, start: w.start - len, end: w.end - len } : w)) })
      else if (q.start < a) cues.push({ ...q, end: a, words: q.words?.filter((w) => w.end <= a) })
      else cues.push({ ...(ripple ? shiftCue({ ...q, start: b }, -len) : { ...q, start: b }), words: q.words?.filter((w) => w.start >= b).map((w) => (ripple ? { ...w, start: w.start - len, end: w.end - len } : w)) })
    }
    return { ...captions, cues }
  }
  const mark = (t: number) => (t <= a ? t : ripple ? Math.max(a, t - len) : t)
  return {
    ...p, clips, captions: p.captions && trimCaptions(p.captions),
    ...(p.extraCaptions ? { extraCaptions: p.extraCaptions.map(trimCaptions) } : {}),
    ...(p.markers ? { markers: p.markers.filter((m) => !ripple || m.t < a || m.t >= b).map((m) => ({ ...m, t: mark(m.t) })) } : {}),
    ...(p.inOut ? { inOut: { in: mark(p.inOut.in), out: mark(p.inOut.out) } } : {}),
  }
}

// ───────────────────────── transcript-driven editing ─────────────────────────
function requireCaptions(p: Project) {
  if (!p.captions?.cues.length) throw new CommandError('Generate captions first — this works on the transcript')
  return p.captions
}
/** Ripple-cuts word ranges and removes the cut words from the caption text. */
function cutWordRanges(p: Project, ranges: { start: number; end: number }[]): Project {
  let out = p
  for (const r of [...mergeRanges(ranges)].reverse()) out = cutRange(out, r.start, r.end, true, true)
  return out
}

const shiftCue = <T extends { start: number; end: number; words?: { text: string; start: number; end: number }[] }>(q: T, d: number): T => ({
  ...q, start: q.start + d, end: q.end + d, words: q.words?.map((w) => ({ ...w, start: w.start + d, end: w.end + d })),
})


type GradientSpec = Extract<NonNullable<Clip['background']>, { kind: 'gradient' }>
function applyLayerSettings(c: Clip, st: z.infer<typeof LayerSettings>): Clip {
  const cur: GradientSpec = c.background?.kind === 'gradient' ? c.background : { kind: 'gradient', from: c.background?.kind === 'solid' ? c.background.color : '#000000', to: c.background?.kind === 'solid' ? c.background.color : '#000000', angle: 0 }
  const { blend, opacity, ...g } = st
  const bg: GradientSpec = { ...cur, ...Object.fromEntries(Object.entries(g).filter(([, v]) => v !== undefined)) }
  return { ...c, background: bg, blend: blend ?? c.blend, transform: opacity !== undefined ? { ...c.transform, opacity } : c.transform }
}

/** Layer tracks sit just below the top overlay track so logos/images stay above colour washes. */
function layerTrackFor(p: Project, start: number, dur: number): { p: Project; trackId: string } {
  const ids = ['layer', 'layer2', 'layer3']
  const free = ids.find((id) => p.tracks.some((t) => t.id === id) && !wouldOverlap(p, id, start, dur))
  if (free) return { p, trackId: free }
  const missing = ids.find((id) => !p.tracks.some((t) => t.id === id))
  if (!missing) return { p, trackId: 'layer3' }
  const track = { id: missing, kind: 'video' as const, name: missing === 'layer' ? 'Layer' : `Layer ${missing.slice(5)}`, muted: false, hidden: false, locked: false }
  const top = p.tracks.findIndex((t) => t.id === 'v3')
  const at = top >= 0 ? top : p.tracks.length
  return { p: { ...p, tracks: [...p.tracks.slice(0, at), track, ...p.tracks.slice(at)] }, trackId: missing }
}

// ───────────────────────── hooks & pacing helpers ─────────────────────────
const round2 = (t: number) => Math.round(t * 100)

/** Splits every main video clip at [a,b] and runs `fn` on the pieces that lie inside. */
function mapVideoWindow(p: Project, a: number, b: number, fn: (c: Clip) => Clip): Project {
  const clips: Clip[] = []
  for (const c0 of p.clips) {
    if (c0.type !== 'video' || !c0.mediaId || clipEnd(c0) <= a + EPS || c0.start >= b - EPS) { clips.push(c0); continue }
    let pieces: Clip[] = [c0]
    for (const at of [a, b]) {
      pieces = pieces.flatMap((c) => { const sp = splitClipAt(c, at); return sp ? [sp[0], sp[1]] : [c] })
    }
    for (const c of pieces) clips.push(c.start >= a - EPS && clipEnd(c) <= b + EPS ? fn(c) : c)
  }
  return { ...p, clips }
}

/** White flash (pattern interrupt) on a dedicated top video track. */
function addFlash(p: Project, at: number): Project {
  let out = p
  let track = out.tracks.find((t) => t.id === 'vfx')
  if (!track) { track = { id: 'vfx', kind: 'video', name: 'FX', muted: false, hidden: false, locked: false }; out = { ...out, tracks: [...out.tracks, track] } }
  const flash = newClip({
    trackId: 'vfx', type: 'background', name: 'Hook flash', start: Math.max(0, at), duration: 0.24,
    background: { kind: 'solid', color: '#ffffff' }, transitionOut: { type: 'fade', duration: 0.22 },
  })
  return { ...out, clips: [...out.clips.filter((c) => !(c.trackId === 'vfx' && Math.abs(c.start - flash.start) < 0.05)), flash] }
}

/**
 * Puts a library sound effect on a dedicated SFX audio track so that its "hit" lands at `at`.
 * Missing library → CommandError when `strict`, otherwise the sound is silently skipped.
 */
function placeSfx(p: Project, ctx: CommandContext, sound: string, at: number, volume: number | undefined, strict: boolean): Project {
  const def = sfxById(sound)
  if (!def) throw new CommandError(`Unknown sound effect "${sound}"`)
  const m = findSfxMedia(ctx.media, sound)
  if (!m) { if (strict) throw new CommandError('Sound effects are not loaded yet — open the Audio panel once, or retry'); return p }
  const start = Math.max(0, at - def.lead)
  const dur = Math.max(0.05, m.duration)
  const ids = ['sfx', 'sfx2', 'sfx3']
  let out = p
  let trackId = ids.find((id) => out.tracks.some((t) => t.id === id) && !wouldOverlap(out, id, start, dur))
  if (!trackId) {
    const missing = ids.find((id) => !out.tracks.some((t) => t.id === id))
    if (missing) { out = { ...out, tracks: [...out.tracks, { id: missing, kind: 'audio', name: missing === 'sfx' ? 'SFX' : `SFX ${missing.slice(3)}`, muted: false, hidden: false, locked: false }] }; trackId = missing }
    else trackId = 'sfx3'
  }
  const dflt = newClip({ trackId, type: 'audio', name: def.label, duration: dur })
  const clip = newClip({
    trackId, type: 'audio', name: `SFX · ${def.label}`, mediaId: m.id, start: findFreeStart(out, trackId, start, dur), duration: dur, in: 0,
    audio: { ...dflt.audio, role: 'sfx', volume: volume ?? def.volume },
  })
  return { ...out, mediaIds: out.mediaIds.includes(m.id) ? out.mediaIds : [...out.mediaIds, m.id], clips: [...out.clips, clip] }
}

/** Times where the picture really jumps: adjacent clips whose source is not continuous (cuts, silence removals, teaser joins). */
function cutPoints(p: Project): number[] {
  const byTrack = new Map<string, Clip[]>()
  for (const c of p.clips) if (c.type === 'video' && c.mediaId) byTrack.set(c.trackId, [...(byTrack.get(c.trackId) ?? []), c])
  const out: number[] = []
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start)
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i]
      if (Math.abs(b.start - clipEnd(a)) > 0.06) continue
      const continuous = a.mediaId === b.mediaId && Math.abs(b.in - (a.in + a.duration * a.speed)) < 0.06
      if (!continuous) out.push(b.start)
    }
  }
  return out.sort((x, y) => x - y)
}

function addTeaser(p: Project, from: number, duration: number, flash: boolean, sfx: { ctx: CommandContext; sound: string | null; strict: boolean }): Project {
  const total = projectDuration(p)
  const a = from, b = Math.min(total, from + duration)
  if (a >= total - 0.5) throw new CommandError('The teaser start is past the end of the video')
  const L = b - a
  if (L < 0.5) throw new CommandError('Teaser is too short')
  const gmap = new Map<string, string>()
  const copies: Clip[] = []
  for (const c of p.clips) {
    if (c.type === 'text' || (c.type === 'audio' && (c.audio.role === 'music' || c.audio.role === 'sfx'))) continue
    const s = c.start, e = clipEnd(c)
    if (e <= a + EPS || s >= b - EPS) continue
    const s2 = Math.max(s, a), e2 = Math.min(e, b)
    if (e2 - s2 < 0.05) continue
    const off = (s2 - s) * c.speed
    const copy: Clip = { ...shiftKeys(structuredClone(c), s2 - s), id: uid('clp'), start: s2 - a, duration: e2 - s2, in: c.in + off, transitionIn: null, transitionOut: null, audio: { ...c.audio, fadeIn: 0, fadeOut: 0 } }
    if (c.group) { if (!gmap.has(c.group)) gmap.set(c.group, uid('grp')); copy.group = gmap.get(c.group)! }
    if (c.reframe) copy.reframe = shiftReframe(c.reframe, off)
    copies.push(copy)
  }
  if (!copies.length) throw new CommandError('Nothing to copy at that time')
  let captions = p.captions
  if (captions) {
    const teaserCues: Cue[] = captions.cues.filter((q) => q.end > a && q.start < b).map((q) => ({
      ...q, id: uid('cue'), start: Math.max(q.start, a) - a, end: Math.min(q.end, b) - a,
      words: q.words?.filter((w) => w.end > a && w.start < b).map((w) => ({ ...w, start: Math.max(w.start, a) - a, end: Math.min(w.end, b) - a })),
    }))
    captions = { ...captions, cues: [...teaserCues, ...captions.cues.map((q) => shiftCue(q, L))] }
  }
  const later = {
    ...(p.extraCaptions ? { extraCaptions: p.extraCaptions.map((t) => ({ ...t, cues: t.cues.map((q) => shiftCue(q, L)) })) } : {}),
    ...(p.markers ? { markers: p.markers.map((m) => ({ ...m, t: m.t + L })) } : {}),
  }
  let out: Project = { ...p, ...later, clips: [...copies, ...p.clips.map((c) => ({ ...c, start: c.start + L }))], captions }
  if (flash) out = addFlash(out, L)
  if (sfx.sound) out = placeSfx(out, sfx.ctx, sfx.sound, L, undefined, sfx.strict)
  return out
}

// ───────────────────────── reducer ─────────────────────────
/** The display fonts have no Sinhala letters, so every pack would fall back to the same plain font. */
function fitSinhala(style: CaptionStyle, cues: { text: string }[]): CaptionStyle {
  if (!cues.some((q) => /[\u0D80-\u0DFF]/.test(q.text)) || FONT_FAMILIES.find((f) => f.family === style.font)?.sinhala) return style
  const loud = (style.weight ?? 700) >= 900 || !['Inter', 'Poppins', 'Montserrat'].includes(style.font)
  return { ...style, font: loud ? 'AF Sigiri' : 'Noto Sans Sinhala', weight: loud ? 400 : 800, uppercase: false }
}

/** Behind the head, captions must sit high: at their usual height the body would hide them completely. */
export function placeCaptions(style: CaptionStyle, behind: boolean): CaptionStyle {
  if (behind) return { ...style, behind: { outline: 0, color: '#ffffff' }, positionY: 0.36, box: false }
  return style.behind ? { ...style, behind: undefined, positionY: 0.76 } : style
}

export function applyCommand(p0: Project, cmd: PureCommand, ctx: CommandContext = {}): Project {
  const p = p0
  switch (cmd.action) {
    case 'adjust_color': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, grade: { ...c.grade, ...cmd.settings, preset: cmd.settings.preset !== undefined ? cmd.settings.preset : c.grade.preset } }))
    }
    case 'apply_preset': {
      const preset = COLOR_PRESETS.find((x) => x.id === cmd.preset || x.label.toLowerCase() === cmd.preset.toLowerCase())
      if (!preset) throw new CommandError(`Unknown colour preset "${cmd.preset}"`)
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, grade: { ...mixGrade(defaultGrade(), preset.grade, cmd.intensity ?? 1), lut: c.grade.lut, preset: preset.id } }))
    }
    case 'apply_lighting': {
      const preset = LIGHTING_PRESETS.find((x) => x.id === cmd.preset || x.label.toLowerCase() === cmd.preset.toLowerCase())
      if (!preset) throw new CommandError(`Unknown lighting preset "${cmd.preset}"`)
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, grade: { ...mixGrade(c.grade, preset.grade, cmd.intensity ?? 1) } }))
    }
    case 'reset_color': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, grade: defaultGrade() }))
    }
    case 'set_transform': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, transform: { ...c.transform, ...cmd.settings, crop: normalizeCrop({ ...c.transform.crop, ...(cmd.settings.crop ?? {}) }) } }))
    }
    case 'set_layout': {
      if (!cmd.layout) return clearLayout(p, cmd.target)
      try { return applyLayout(p, cmd.target, cmd.layout, cmd.fill ?? false, ctx.media ?? {}) } catch (e) { throw new CommandError((e as Error).message) }
    }
    case 'set_frame': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      let out = mapClips(p, ids, (c) => ({ ...c, frame: cmd.frame }))
      // a laid-out item is re-fitted so the frame stays inside its area
      for (const c of out.clips.filter((x) => ids.has(x.id) && x.layout?.owner === x.id)) out = applyLayout(out, c.id, c.layout!.kind as LayoutKind, c.layout!.fill, ctx.media ?? {})
      return out
    }
    case 'set_keyframe': {
      const c = clipById(p, cmd.target)
      if (!c) throw new CommandError(`Unknown clip "${cmd.target}"`)
      const t = +Math.max(0, Math.min(c.duration, cmd.at - c.start)).toFixed(3)
      const list = c.keys?.[cmd.prop] ?? []
      const value = cmd.value ?? baseValue(c, cmd.prop)
      const prev = list.find((k) => Math.abs(k.t - t) < 0.04)
      const next = [...list.filter((k) => k !== prev), { t, v: value, ease: cmd.ease ?? prev?.ease ?? true }].sort((a, b) => a.t - b.t)
      return mapClips(p, new Set([c.id]), (x) => ({ ...x, keys: { ...x.keys, [cmd.prop]: next } }))
    }
    case 'remove_keyframe': {
      const c = clipById(p, cmd.target)
      if (!c) throw new CommandError(`Unknown clip "${cmd.target}"`)
      const next = cmd.at === undefined ? [] : (c.keys?.[cmd.prop] ?? []).filter((k) => Math.abs(k.t - (cmd.at! - c.start)) >= 0.04)
      return mapClips(p, new Set([c.id]), (x) => {
        const keys = { ...x.keys, [cmd.prop]: next }
        if (!next.length) delete keys[cmd.prop]
        return { ...x, keys: Object.keys(keys).length ? keys : undefined }
      })
    }
    case 'set_chroma': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, chroma: cmd.chroma }))
    }
    case 'set_mask': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, mask: cmd.mask }))
    }
    case 'set_backdrop': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, backdrop: cmd.settings && { ...(c.backdrop ?? defaultBackdrop()), ...cmd.settings } }))
    }
    case 'add_adjustment': {
      // above every picture it has to affect
      let out = p
      let track = out.tracks.find((t) => t.kind === 'video' && t.id.startsWith('adj') && !wouldOverlap(out, t.id, cmd.start, cmd.duration))
      if (!track) {
        const nth = out.tracks.filter((t) => t.id.startsWith('adj')).length + 1
        track = { id: `adj${nth}_${uid('t')}`, kind: 'video', name: nth > 1 ? `Effects ${nth}` : 'Effects', muted: false, hidden: false, locked: false }
        out = { ...out, tracks: [...out.tracks, track] }
      }
      const clip = newClip({ trackId: track.id, type: 'adjustment', name: cmd.region ? 'Blur area' : 'Adjustment layer', start: cmd.start, duration: cmd.duration, region: cmd.region ?? null, blur: cmd.blur ?? (cmd.region ? 0.6 : 0) })
      return { ...out, clips: [...out.clips, clip] }
    }
    case 'set_region': {
      return mapClips(p, new Set([cmd.target]), (c) => (c.region ? { ...c, region: { ...c.region, ...cmd.settings } } : c))
    }
    case 'speed_ramp': {
      const c = clipById(p, cmd.target)
      if (!c || (c.type !== 'video' && c.type !== 'audio')) throw new CommandError('Select a video or audio clip')
      const speeds = SPEED_RAMPS[cmd.preset].speeds
      const src = (c.duration * c.speed) / speeds.length
      if (src / Math.max(...speeds) < 0.1) throw new CommandError('This clip is too short for a speed ramp')
      let at = c.start
      const pieces = speeds.map((speed, i) => {
        const piece: Clip = {
          ...c, id: i ? uid('clp') : c.id, start: at, duration: src / speed, speed, in: c.in + src * i, keys: undefined,
          reframe: c.reframe && shiftReframe(c.reframe, src * i),
          transitionIn: i === 0 ? c.transitionIn : null, transitionOut: i === speeds.length - 1 ? c.transitionOut : null,
          audio: { ...c.audio, fadeIn: i === 0 ? c.audio.fadeIn : 0, fadeOut: i === speeds.length - 1 ? c.audio.fadeOut : 0 },
        }
        at += piece.duration
        return piece
      })
      const delta = at - clipEnd(c)
      const clips = p.clips.flatMap((x) => (x.id === c.id ? pieces : x.trackId === c.trackId && x.start >= clipEnd(c) - EPS ? [{ ...x, start: Math.max(0, x.start + delta) }] : [x]))
      return { ...p, clips }
    }
    case 'insert_freeze': {
      const c = clipById(p, cmd.target)
      const m = ctx.media?.[cmd.mediaId]
      if (!c || c.type !== 'video') throw new CommandError('Select a video clip')
      if (!m) throw new CommandError('The frame could not be saved')
      const at = Math.max(c.start, Math.min(clipEnd(c), cmd.at))
      const dur = cmd.duration ?? 2
      const pair = splitClipAt(c, at)
      const split = pair ? p.clips.flatMap((x) => (x.id === c.id ? pair : [x])) : p.clips
      // everything from the freeze point on (except music) makes room
      const cut = pair ? at : at - c.start < c.duration / 2 ? c.start : clipEnd(c)
      const moves = (x: Clip) => x.start >= cut - EPS && !(x.type === 'audio' && x.audio.role === 'music')
      const later = <T extends { start: number; end: number; words?: Word[] }>(q: T) => (q.start >= cut - EPS ? shiftCue(q, dur) : q)
      const still = newClip({ trackId: c.trackId, type: 'image', name: 'Freeze frame', mediaId: m.id, start: cut, duration: dur, transform: c.transform, grade: c.grade, frame: c.frame, mask: c.mask })
      return {
        ...p,
        mediaIds: p.mediaIds.includes(m.id) ? p.mediaIds : [...p.mediaIds, m.id],
        clips: [...split.map((x) => (moves(x) ? { ...x, start: x.start + dur } : x)), still],
        captions: p.captions && { ...p.captions, cues: p.captions.cues.map(later) },
        ...(p.extraCaptions ? { extraCaptions: p.extraCaptions.map((t) => ({ ...t, cues: t.cues.map(later) })) } : {}),
        ...(p.markers ? { markers: p.markers.map((k) => (k.t >= cut ? { ...k, t: k.t + dur } : k)) } : {}),
      }
    }
    case 'set_blur': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, blur: cmd.blur }))
    }
    case 'set_speed': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => {
        const srcSpan = c.duration * c.speed
        return { ...c, speed: cmd.speed, duration: Math.max(0.04, srcSpan / cmd.speed) }
      })
    }
    case 'set_audio': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, audio: { ...c.audio, ...cmd.settings } }))
    }
    case 'set_reframe': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => ({ ...c, reframe: cmd.reframe, transform: cmd.reframe ? { ...c.transform, fit: 'cover', x: 0, y: 0, scale: 1 } : c.transform }))
    }
    case 'set_cutout': {
      return mapClips(p, new Set([cmd.target]), (c) => ({ ...c, cutout: cmd.cutout }))
    }
    case 'split': {
      const targets = resolveTargets(p, cmd.target, ctx).filter((c) => cmd.at > c.start && cmd.at < clipEnd(c))
      if (!targets.length) throw new CommandError('Nothing to split at that time')
      const ids = new Set(targets.map((c) => c.id))
      const clips: Clip[] = []
      for (const c of p.clips) {
        if (!ids.has(c.id)) { clips.push(c); continue }
        const pair = splitClipAt(c, cmd.at)
        if (pair) clips.push(pair[0], pair[1]); else clips.push(c)
      }
      return { ...p, clips }
    }
    case 'trim': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => {
        let { start, duration, in: inn } = c
        const end0 = clipEnd(c)
        if (cmd.start !== undefined) {
          const ns = Math.min(Math.max(0, cmd.start), end0 - 0.05)
          // source can't go below 0
          const delta = ns - start
          const newIn = inn + delta * c.speed
          if (newIn < 0) { start = start - inn / c.speed; duration = end0 - start; inn = 0 } else { start = ns; duration = end0 - ns; inn = newIn }
        }
        if (cmd.end !== undefined) duration = Math.max(0.05, Math.min(cmd.end, Number.MAX_SAFE_INTEGER) - start)
        // clamp to media length
        const m = c.mediaId ? ctx.media?.[c.mediaId] : undefined
        if (m && m.duration > 0 && (c.type === 'video' || c.type === 'audio')) {
          const maxDur = Math.max(0.05, (m.duration - inn) / c.speed)
          duration = Math.min(duration, maxDur)
        }
        return { ...shiftKeys(c, start - c.start), start, duration, in: inn, reframe: c.reframe && inn !== c.in ? shiftReframe(c.reframe, (inn - c.in)) : c.reframe }
      })
    }
    case 'move': {
      const c = clipById(p, cmd.target)
      if (!c) throw new CommandError(`Unknown clip "${cmd.target}"`)
      const trackId = cmd.trackId ?? c.trackId
      const tr = p.tracks.find((t) => t.id === trackId)
      if (!tr) throw new CommandError(`Unknown track "${trackId}"`)
      const compatible = (c.type === 'audio') === (tr.kind === 'audio')
      if (!compatible) throw new CommandError('Clip type does not match track type')
      const delta = cmd.start - c.start
      const grouped = c.group ? p.clips.filter((x) => x.group === c.group && x.id !== c.id) : []
      const ids = new Set([c.id, ...grouped.map((g) => g.id)])
      return {
        ...p,
        clips: p.clips.map((x) => (x.id === c.id ? { ...x, start: cmd.start, trackId } : ids.has(x.id) ? { ...x, start: Math.max(0, x.start + delta) } : x)),
      }
    }
    case 'delete': {
      const targets = resolveTargets(p, cmd.target, ctx)
      const ids = new Set(targets.map((c) => c.id))
      let clips = p.clips.filter((c) => !ids.has(c.id))
      if (cmd.ripple) {
        for (const d of [...targets].sort((a, b) => b.start - a.start)) {
          clips = clips.map((c) => (c.trackId === d.trackId && c.start >= clipEnd(d) - EPS ? { ...c, start: c.start - d.duration } : c))
        }
      }
      return { ...p, clips }
    }
    case 'duplicate': {
      const c = clipById(p, cmd.target)
      if (!c) throw new CommandError(`Unknown clip "${cmd.target}"`)
      const start = findFreeStart(p, c.trackId, clipEnd(c), c.duration)
      return { ...p, clips: [...p.clips, { ...structuredClone(c), id: uid('clp'), start, group: null, layout: null }] }
    }
    case 'detach_audio': {
      const c = clipById(p, cmd.target)
      if (!c || c.type !== 'video' || !c.mediaId) throw new CommandError('Select a video clip with audio')
      const m = ctx.media?.[c.mediaId]
      if (m && !m.hasAudio) throw new CommandError('This clip has no audio track')
      if (hasDetachedAudio(p, c)) throw new CommandError('The audio of this clip is already detached')
      // the sound must stay under its picture, so use an audio track that is free there instead of sliding it later
      const open = p.tracks.filter((t) => t.kind === 'audio' && !t.locked && !wouldOverlap(p, t.id, c.start, c.duration))
      const free = open.find((t) => /voice/i.test(t.name)) ?? open[0]
      let p2 = p, trackId = free?.id
      if (!trackId) {
        trackId = uid('a')
        const n = p.tracks.filter((t) => t.kind === 'audio').length + 1
        p2 = { ...p, tracks: [...p.tracks, { id: trackId, kind: 'audio', name: `Audio ${n}`, muted: false, hidden: false, locked: false }] }
      }
      const linked = cmd.linked ?? true
      const group = linked ? (c.group ?? uid('grp')) : c.group
      const audio = newClip({
        trackId, type: 'audio', name: `${c.name} (audio)`, mediaId: c.mediaId, start: c.start, duration: c.duration, in: c.in, speed: c.speed,
        audio: { ...c.audio, muted: false, role: 'voice' }, group: linked ? group : null,
      })
      if (c.keys?.volume) audio.keys = { volume: structuredClone(c.keys.volume) }
      return {
        ...p2,
        clips: [...p2.clips.map((x) => (x.id === c.id ? { ...x, group, audio: { ...x.audio, muted: true } } : x)), audio],
      }
    }
    case 'unlink_audio': {
      const c = clipById(p, cmd.target)
      if (!c?.group || !isLinkedAV(p, c)) throw new CommandError('This clip is not linked to any audio')
      return { ...p, clips: p.clips.map((x) => (x.group === c.group ? { ...x, group: null } : x)) }
    }
    case 'add_text': {
      const { p: p2, trackId } = ensureTrack(p, 'video', 'v3')
      const style: TextStyle = { ...defaultTextStyle(), ...(cmd.style ?? {}) }
      const clip = newClip({
        trackId, type: 'text', name: cmd.content.slice(0, 24), start: cmd.start, duration: cmd.duration,
        text: { content: cmd.content, style, animation: cmd.animation ?? 'fade' },
      })
      clip.transform = { ...clip.transform, x: cmd.x ?? 0, y: cmd.y ?? 0.35 }
      return { ...p2, clips: [...p2.clips, clip] }
    }
    case 'add_background': {
      const { p: p2, trackId } = ensureTrack(p, 'video', cmd.trackId ?? 'v1')
      const clip = newClip({ trackId, type: 'background', name: cmd.background.kind === 'solid' ? 'Solid' : 'Gradient', start: cmd.start, duration: cmd.duration, background: cmd.background })
      return { ...p2, clips: [...p2.clips, clip] }
    }
    case 'add_media_clip': {
      const m = ctx.media?.[cmd.mediaId]
      if (!m) throw new CommandError(`Unknown media "${cmd.mediaId}"`)
      if (m.kind === 'lut' || m.kind === 'matte') throw new CommandError('This media cannot be placed on the timeline')
      const wantAudio = m.kind === 'audio' || cmd.track === 'audio'
      if (wantAudio && !m.hasAudio) throw new CommandError('This media has no audio')
      const kind = wantAudio ? 'audio' : 'video'
      if (cmd.trackId) {
        const tr = p.tracks.find((t) => t.id === cmd.trackId)
        if (tr && tr.kind !== kind) throw new CommandError(tr.kind === 'audio' ? 'Drop video/images on a video track' : 'Drop audio on an audio track')
      }
      const preferred = cmd.trackId ?? (kind === 'audio' ? (cmd.role === 'music' ? 'a2' : 'a1') : 'v1')
      const { p: p2, trackId } = ensureTrack(p, kind, preferred)
      const duration = m.kind === 'image' ? 5 : Math.max(0.1, m.duration)
      const start = findFreeStart(p2, trackId, cmd.start ?? 0, duration)
      const type: Clip['type'] = wantAudio ? 'audio' : m.kind === 'image' ? 'image' : 'video'
      const dflt = newClip({ trackId, type, name: m.name, duration })
      const clip = newClip({
        trackId, type, name: m.name, mediaId: m.id, start, duration, in: 0,
        audio: { ...dflt.audio, role: cmd.role ?? 'other', volume: cmd.volume ?? 1 },
      })
      return { ...p2, mediaIds: p2.mediaIds.includes(m.id) ? p2.mediaIds : [...p2.mediaIds, m.id], clips: [...p2.clips, clip] }
    }
    case 'add_transition': {
      const ids = new Set(resolveTargets(p, cmd.target, ctx).map((c) => c.id))
      return mapClips(p, ids, (c) => {
        const t = { type: cmd.type, duration: Math.min(cmd.duration, c.duration / 2) }
        return cmd.edge === 'in' ? { ...c, transitionIn: t } : { ...c, transitionOut: t }
      })
    }
    case 'set_format': {
      const plat = cmd.platform ? platformById(cmd.platform) : undefined
      if (cmd.platform && !plat) throw new CommandError(`Unknown platform "${cmd.platform}"`)
      return {
        ...p,
        settings: {
          ...p.settings,
          width: cmd.width ?? plat?.width ?? p.settings.width,
          height: cmd.height ?? plat?.height ?? p.settings.height,
          fps: cmd.fps ?? plat?.fps ?? p.settings.fps,
          platform: plat?.id ?? p.settings.platform,
        },
      }
    }
    case 'cut_ranges': {
      const ranges = mergeRanges(cmd.ranges)
      let out = p
      for (const r of [...ranges].reverse()) out = cutRange(out, r.start, r.end, cmd.ripple ?? true)
      return out
    }
    case 'keep_ranges': {
      const keep = mergeRanges(cmd.ranges)
      const total = projectDuration(p)
      const remove: { start: number; end: number }[] = []
      let cur = 0
      for (const k of keep) { if (k.start > cur) remove.push({ start: cur, end: k.start }); cur = Math.max(cur, k.end) }
      if (cur < total) remove.push({ start: cur, end: total })
      return applyCommand(p, { action: 'cut_ranges', ranges: remove.length ? remove : [{ start: total, end: total + 0.02 }], ripple: true }, ctx)
    }
    case 'remove_fillers': {
      const cap = requireCaptions(p)
      const hits = detectFillers(cap.cues, { soft: cmd.soft, extra: cmd.words })
      if (!hits.length) return p
      return cutWordRanges(p, wordRanges(cap.cues, hits, cmd.pad ?? 0.08))
    }
    case 'delete_words': {
      const cap = requireCaptions(p)
      const spans = cmd.words.map((w) => {
        const q = cap.cues.find((x) => x.id === w.cue)
        if (!q) throw new CommandError(`Unknown caption "${w.cue}"`)
        const n = cueWords(q).length
        const from = Math.min(w.from, w.to), to = Math.max(w.from, w.to)
        if (to >= n) throw new CommandError(`Caption has only ${n} words`)
        return { cueId: q.id, from, to }
      })
      return cutWordRanges(p, wordRanges(cap.cues, spans, cmd.pad ?? 0.06))
    }
    case 'highlight_keywords': {
      const cap = requireCaptions(p)
      const per = cmd.perCue ?? 1
      const cues = cap.cues.map((q) => {
        const words = cueWords(q).map(({ key: _k, ...w }) => w as Word)
        if (cmd.clear) return { ...q, words }
        const idx = pickKeywords({ ...q, words }, { max: per, custom: cmd.keywords })
        return { ...q, words: words.map((w, i) => (idx.includes(i) ? { ...w, key: true } : w)) }
      })
      const style = cmd.clear ? cap.style : { ...cap.style, keywordColor: cmd.color ?? cap.style.keywordColor ?? '#ffd400', keywordScale: cmd.scale ?? cap.style.keywordScale }
      return { ...p, captions: { ...cap, cues, style } }
    }
    case 'mark_word': {
      const cap = requireCaptions(p)
      const q = cap.cues.find((x) => x.id === cmd.cue)
      if (!q) throw new CommandError(`Unknown caption "${cmd.cue}"`)
      const words = cueWords(q)
      if (cmd.index >= words.length) throw new CommandError(`Caption has only ${words.length} words`)
      const style = cmd.key && !cap.style.keywordColor ? { ...cap.style, keywordColor: '#ffd400' } : cap.style
      return { ...p, captions: { ...cap, style, cues: cap.cues.map((x) => (x.id === q.id ? { ...x, words: words.map((w, i) => (i === cmd.index ? (cmd.key ? { ...w, key: true } : (({ key: _k, ...r }) => r)(w)) : w)) } : x)) } }
    }
    case 'add_emojis': {
      const cap = requireCaptions(p)
      const base = cmd.clear ? cap.cues.map(({ emoji: _e, ...q }) => q as Cue) : cap.cues
      const plan = planEmojis(base, cmd.density ?? 0.5)
      return { ...p, captions: { ...cap, cues: base.map((q) => (q.emoji ? q : plan.has(q.id) ? { ...q, emoji: plan.get(q.id) } : q)), style: { ...cap.style, showEmoji: true } } }
    }
    case 'set_cue_emoji': {
      const cap = requireCaptions(p)
      if (!cap.cues.some((x) => x.id === cmd.cue)) throw new CommandError(`Unknown caption "${cmd.cue}"`)
      return { ...p, captions: { ...cap, style: cmd.emoji ? { ...cap.style, showEmoji: true } : cap.style, cues: cap.cues.map((q) => (q.id === cmd.cue ? (cmd.emoji ? { ...q, emoji: cmd.emoji } : (({ emoji: _e, ...r }) => r)(q)) : q)) } }
    }
    case 'add_layer': {
      const preset = cmd.preset ? layerPresetById(cmd.preset) : undefined
      if (cmd.preset && !preset) throw new CommandError(`Unknown layer preset "${cmd.preset}"`)
      const start = cmd.start ?? 0
      const dur = cmd.duration ?? Math.max(1, projectDuration(p) - start)
      const { p: p2, trackId } = layerTrackFor(p, start, dur)
      const base = preset?.spec ?? { kind: 'gradient' as const, from: '#000000', to: '#000000', angle: 0, shape: 'linear' as const, fromAlpha: 0.6, toAlpha: 0, stop: 0.5 }
      let clip = newClip({ trackId, type: 'background', name: `Layer · ${preset?.label ?? 'Custom'}`, start: findFreeStart(p2, trackId, start, dur), duration: dur, background: { ...base }, blend: preset?.blend ?? 'normal' })
      clip.transform = { ...clip.transform, opacity: preset?.opacity ?? 1 }
      if (cmd.settings) clip = applyLayerSettings(clip, cmd.settings)
      return { ...p2, clips: [...p2.clips, clip] }
    }
    case 'set_layer': {
      const c = clipById(p, cmd.target)
      if (!c || c.type !== 'background') throw new CommandError('Select a colour / gradient layer')
      return mapClips(p, new Set([c.id]), (x) => applyLayerSettings(x, cmd.settings))
    }
    case 'add_hook': {
      const tpl = cmd.template ? hookTemplateById(cmd.template) : HOOK_TEMPLATES[0]
      if (!tpl) throw new CommandError(`Unknown hook template "${cmd.template}"`)
      const t0 = cmd.start ?? 0, dur = cmd.duration ?? tpl.duration
      // replace an earlier hook title instead of stacking a second one
      let out: Project = { ...p, clips: p.clips.filter((c) => !(c.type === 'text' && c.name.startsWith('Hook · ') && Math.abs(c.start - t0) < 0.5)) }
      const style: Partial<TextStyle> = { ...tpl.style }
      if (cmd.color) { if (tpl.colorTarget === 'glow') style.glowColor = cmd.color; else if (tpl.colorTarget === 'box') style.boxColor = cmd.color; else style.color = cmd.color }
      // big titles auto-shrink so long text still fits the frame instead of wrapping
      const refW = p.settings.width / (Math.min(p.settings.width, p.settings.height) / 1080)
      const maxSize = style.size ?? 72
      style.size = Math.min(maxSize, fitFontSize(cmd.text, style.font ?? 'Inter', refW, maxSize, 0.95, !!style.uppercase))
      const ratio = style.size / maxSize // keep outline / glow proportional when the title shrinks
      if (ratio < 1) { if (style.outlineWidth) style.outlineWidth = Math.max(3, Math.round(style.outlineWidth * ratio)); if (style.glow) style.glow = Math.max(8, Math.round(style.glow * ratio)) }
      out = applyCommand(out, { action: 'add_text', content: cmd.text, start: t0, duration: dur, style, x: 0, y: tpl.y, animation: tpl.animation }, ctx)
      out.clips[out.clips.length - 1].name = `Hook · ${cmd.text.slice(0, 20)}`
      const pi = cmd.punchIn ?? tpl.punchIn
      if (pi > 1.001) out = mapVideoWindow(out, t0, t0 + dur, (c) => ({ ...c, transform: { ...c.transform, scale: pi } }))
      if (cmd.flash ?? tpl.flash) out = addFlash(out, t0)
      const sound = cmd.sfx ?? tpl.sfx
      if (sound && sound !== 'none') out = placeSfx(out, ctx, sound, t0, undefined, cmd.sfx !== undefined)
      return out
    }
    case 'add_teaser': return addTeaser(p, cmd.from, cmd.duration, cmd.flash ?? true, { ctx, sound: cmd.sfx === 'none' ? null : cmd.sfx ?? 'whoosh', strict: cmd.sfx !== undefined })
    case 'add_sfx': return placeSfx(p, ctx, cmd.sound, cmd.at, cmd.volume, true)
    case 'add_cut_sfx': {
      const sound = cmd.sound ?? 'whoosh', gap = cmd.minGap ?? 0.45
      if (!sfxById(sound)) throw new CommandError(`Unknown sound effect "${sound}"`)
      const existing = p.clips.filter((c) => c.name.startsWith('SFX · ')).map((c) => c.start + (sfxById(sound)?.lead ?? 0))
      let out = p, last = -Infinity, n = 0
      for (const t of cutPoints(p)) {
        if (t - last < gap || existing.some((e) => Math.abs(e - t) < 0.3) || n >= 60) continue
        out = placeSfx(out, ctx, sound, t, cmd.volume, true); last = t; n++
      }
      return out
    }
    case 'jump_cut_zoom': {
      const targets = resolveTargets(p, cmd.target ?? 'all_video', ctx).filter((c) => c.type === 'video' && c.mediaId)
      const amount = cmd.amount ?? 1.08
      const starts = [...new Set(targets.map((c) => round2(c.start)))].sort((x, y) => x - y)
      const scaleFor = new Map(targets.map((c) => [c.id, starts.indexOf(round2(c.start)) % 2 === 1 ? amount : 1]))
      return mapClips(p, new Set(targets.map((c) => c.id)), (c) => ({ ...c, transform: { ...c.transform, scale: scaleFor.get(c.id) ?? 1 } }))
    }
    case 'apply_style_pack': {
      const pack = stylePackById(cmd.pack)
      if (!pack) throw new CommandError(`Unknown style pack "${cmd.pack}"`)
      const target = cmd.target ?? 'all_video'
      let out = p
      if (cmd.color !== false) out = applyCommand(out, { action: 'apply_preset', target, preset: pack.color }, ctx)
      if (cmd.light !== false) out = applyCommand(out, { action: 'apply_lighting', target, preset: pack.light, intensity: pack.lightIntensity }, ctx)
      if (cmd.captions !== false) {
        if (!out.captions) {
          const cp = CAPTION_PRESETS.find((x) => x.id === pack.caption)
          if (!cp) throw new CommandError(`Unknown caption preset "${pack.caption}"`)
          out = { ...out, captions: { language: 'en', provider: null, cues: [], style: { ...cp.style }, visible: true } }
        } else out = applyCommand(out, { action: 'set_caption_style', preset: pack.caption }, ctx)
        out = { ...out, captions: { ...out.captions!, visible: true, style: fitSinhala(out.captions!.style, out.captions!.cues) } }
      }
      if (cmd.captionsBehind !== undefined && out.captions) out = { ...out, captions: { ...out.captions, style: placeCaptions(out.captions.style, cmd.captionsBehind) } }
      if (cmd.format && pack.platform) out = applyCommand(out, { action: 'set_format', platform: pack.platform }, ctx)
      out = packExtras(out, { cover: cmd.format && !!pack.platform, punch: pack.punch, dissolve: pack.dissolve, voiceEq: pack.voiceEq })
      // a pack replaces the opening title and light of the one applied before it
      out = { ...out, clips: out.clips.filter((c) => !(c.name === 'Screen glow' && c.start < 0.5)) }
      if (cmd.hook !== false) {
        out = removeHero(out, 0)
        const text = cmd.hookText ?? pack.hookText
        out = pack.title
          ? heroTitle(out, { text, style: pack.title, start: 0, duration: 3, behind: cmd.titleBehind ?? true })
          : applyCommand(out, { action: 'add_hook', text, template: pack.hook, sfx: cmd.sfx === false ? 'none' : undefined }, ctx)
        // a hook title goes behind the head only when asked: it has to move up there to stay readable
        if (!pack.title && cmd.titleBehind) out = { ...out, clips: out.clips.map((c) => (c.name.startsWith('Hook · ') && c.start < 0.5 ? { ...c, behind: { outline: 0, color: '#ffffff' }, transform: { ...c.transform, y: -0.27 } } : c)) }
      }
      if (cmd.blur ?? pack.blurBackground) {
        const main = mainTrackId(out)
        out = { ...out, clips: out.clips.map((c) => (c.trackId === main && c.type === 'video' ? { ...c, backdrop: { ...(c.backdrop ?? defaultBackdrop()), blur: c.backdrop?.blur || 0.45 } } : c)) }
      }
      if (pack.glow) out = screenGlow(out, 0, pack.glow)
      return out
    }
    case 'add_hero_title': {
      const o = { text: cmd.text, style: cmd.style, start: cmd.start ?? 0, duration: cmd.duration ?? 3, color: cmd.color }
      try { return touch(cmd.behind === 'object' ? behindObject(p, o) : heroTitle(p, { ...o, behind: cmd.behind !== 'none' })) } catch (e) { throw new CommandError((e as Error).message) }
    }
    case 'add_screen_glow': return touch(screenGlow(p, cmd.start ?? 0, cmd.duration ?? Math.max(1, projectDuration(p) - (cmd.start ?? 0))))
    case 'presenter_layout': {
      try { return touch(presenterLayout(p, cmd.target, ctx.media ?? {})) } catch (e) { throw new CommandError((e as Error).message) }
    }
    case 'set_caption_style': {
      if (!p.captions) throw new CommandError('Generate or import captions first')
      let style = p.captions.style
      if (cmd.preset) {
        const preset = CAPTION_PRESETS.find((x) => x.id === cmd.preset || x.label.toLowerCase() === cmd.preset!.toLowerCase())
        if (!preset) throw new CommandError(`Unknown caption preset "${cmd.preset}"`)
        style = { ...preset.style }
      }
      if (cmd.settings) style = { ...style, ...cmd.settings }
      return { ...p, captions: { ...p.captions, style } }
    }
  }
  return touch(p)
}

/** Parse + validate unknown AI/JSON input into commands. Invalid entries are reported, never executed. */
/**
 * Gemini (and the spec's example `{"contrast": 1.15, "saturation": 1.08}`) sometimes express contrast / saturation /
 * brightness / vibrance as multipliers around 1.0. Our grade model is additive (−1‥1), so multipliers in (1, 3] are
 * converted to the equivalent offset (1.15 → +0.15). Values already inside −1‥1 are left alone.
 */
function normaliseGradeSettings(r: unknown): unknown {
  if (!r || typeof r !== 'object') return r
  const o = r as { action?: string; settings?: Record<string, unknown> }
  if (o.action !== 'adjust_color' || !o.settings || typeof o.settings !== 'object') return r
  const settings = { ...o.settings }
  for (const k of ['contrast', 'saturation', 'brightness', 'vibrance']) {
    const v = settings[k]
    if (typeof v === 'number' && v > 1 && v <= 3) settings[k] = +(v - 1).toFixed(3)
  }
  return { ...o, settings }
}

export function parseCommands(raw: unknown[]): { commands: Command[]; errors: string[] } {
  const commands: Command[] = []
  const errors: string[] = []
  raw.forEach((r0, i) => {
    const r = normaliseGradeSettings(r0)
    const res = CommandSchema.safeParse(r)
    if (res.success) commands.push(res.data as Command)
    else errors.push(`#${i + 1} ${(r as { action?: string })?.action ?? '?'}: ${res.error.issues.slice(0, 2).map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`)
  })
  return { commands, errors }
}

/** Dry-run a list of pure commands against a project; returns result project and per-command errors. */
export function dryRun(p: Project, cmds: Command[], ctx: CommandContext): { project: Project; errors: (string | null)[] } {
  let cur = p
  const errors: (string | null)[] = []
  for (const c of cmds) {
    if (isJobCommand(c)) { errors.push(null); continue }
    try { cur = applyCommand(cur, c as PureCommand, ctx); errors.push(null) } catch (e) { errors.push(e instanceof Error ? e.message : String(e)) }
  }
  return { project: cur, errors }
}

export function describeCommand(c: Command, p: Project): string {
  const name = (t: string | string[] | undefined) => {
    if (t === undefined || t === 'selected') return 'selected clips'
    const arr = Array.isArray(t) ? t : [t]
    return arr.map((x) => (['all', 'all_video', 'all_audio', 'all_text'].includes(x) ? x.replace('_', ' ') : clipById(p, x)?.name ?? x)).join(', ')
  }
  switch (c.action) {
    case 'adjust_color': return `Adjust colour on ${name(c.target)}: ${Object.entries(c.settings).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${(v as number) > 0 ? '+' : ''}${(v as number).toFixed(2)}`).join(', ')}`
    case 'apply_preset': return `Apply “${c.preset}” colour preset to ${name(c.target)}`
    case 'apply_lighting': return `Apply “${c.preset}” lighting to ${name(c.target)}`
    case 'reset_color': return `Reset colour on ${name(c.target)}`
    case 'set_transform': return `Transform ${name(c.target)}: ${Object.keys(c.settings).join(', ')}`
    case 'set_speed': return `Set speed of ${name(c.target)} to ${c.speed}×`
    case 'set_audio': return `Audio on ${name(c.target)}: ${Object.entries(c.settings).map(([k, v]) => `${k}=${v}`).join(', ')}`
    case 'split': return `Split ${name(c.target)} at ${c.at.toFixed(2)}s`
    case 'trim': return `Trim ${name(c.target)}${c.start !== undefined ? ` start→${c.start.toFixed(2)}s` : ''}${c.end !== undefined ? ` end→${c.end.toFixed(2)}s` : ''}`
    case 'move': return `Move ${name(c.target)} to ${c.start.toFixed(2)}s`
    case 'delete': return `Delete ${name(c.target)}`
    case 'duplicate': return `Duplicate ${name(c.target)}`
    case 'detach_audio': return `Detach audio from ${name(c.target)}`
    case 'unlink_audio': return `Unlink audio and video of ${name(c.target)}`
    case 'add_text': return `Add text “${c.content}” at ${c.start.toFixed(1)}s for ${c.duration.toFixed(1)}s`
    case 'add_background': return `Add ${c.background.kind} background`
    case 'add_media_clip': return `Add media “${c.mediaId}” to the timeline`
    case 'add_transition': return `Add ${c.type} transition (${c.edge}) to ${name(c.target)}`
    case 'set_format': return `Set format ${c.platform ?? `${c.width}×${c.height}`}`
    case 'cut_ranges': return `Remove ${c.ranges.length} section(s) (${c.ranges.reduce((s, r) => s + r.end - r.start, 0).toFixed(1)}s total)`
    case 'keep_ranges': return `Keep only ${c.ranges.length} section(s) (${c.ranges.reduce((s, r) => s + r.end - r.start, 0).toFixed(1)}s total)`
    case 'set_caption_style': return `Caption style ${c.preset ?? 'changes'}`
    case 'set_reframe': return `Auto-reframe ${name(c.target)}`
    case 'set_cutout': return `Set background-removal result on ${name(c.target)}`
    case 'set_layout': return c.layout ? `Screen layout ${c.layout} for ${name(c.target)}` : `Remove the screen layout of ${name(c.target)}`
    case 'set_frame': return `${c.frame ? `Add a ${c.frame} frame to` : 'Remove the frame from'} ${name(c.target)}`
    case 'set_blur': return `Blur ${name(c.target)} ${Math.round(c.blur * 100)}%`
    case 'generate_captions': return `Generate ${c.language ?? 'auto'} captions (AI transcription)`
    case 'remove_background': return `Remove background from ${name(c.target)} (AI segmentation)`
    case 'replace_background': return `Replace background of ${name(c.target)} with ${c.background.kind}${c.background.kind === 'ai' ? `: “${c.background.prompt}”` : ''}`
    case 'auto_reframe': return `Auto-reframe ${name(c.target)} to keep the ${c.subject === 'person' ? 'person' : 'speaker’s face'} centred`
    case 'make_vertical': return `Turn ${name(c.target ?? 'all_video')} into a ${c.platform ?? 'tiktok'} 9:16 short that follows the speaker’s face`
    case 'auto_enhance': return `AI auto-enhance ${name(c.target)}`
    case 'match_look': return `Match the look of ${name(c.target)} to a reference (${Math.round((c.strength ?? 0.8) * 100)}%)`
    case 'add_hook': return `Add hook “${c.text}” (${c.template ?? 'big-question'})`
    case 'add_layer': return `Add ${c.preset ?? 'custom'} colour layer`
    case 'set_layer': return `Edit colour layer ${name(c.target)}`
    case 'add_sfx': return `Sound effect “${c.sound}” at ${c.at.toFixed(2)}s`
    case 'add_cut_sfx': return `Add “${c.sound ?? 'whoosh'}” sound on every cut`
    case 'add_teaser': return `Cold-open teaser: copy ${c.duration.toFixed(1)}s from ${c.from.toFixed(1)}s to the start`
    case 'jump_cut_zoom': return `Alternate punch-in zoom (${(c.amount ?? 1.08).toFixed(2)}×) on ${name(c.target ?? 'all_video')}`
    case 'apply_style_pack': return `Apply style pack “${c.pack}”${c.hook === false ? '' : ' with hook'}`
    case 'remove_fillers': return `Remove filler words (um, uh…)${c.soft ? ' incl. “like / you know”' : ''} from the video`
    case 'delete_words': return `Delete ${c.words.length} word range(s) from the transcript and cut the video`
    case 'highlight_keywords': return c.clear ? 'Clear keyword highlights' : `Highlight ${c.perCue ?? 1} keyword(s) per caption`
    case 'mark_word': return `${c.key ? 'Highlight' : 'Un-highlight'} word ${c.index + 1} of a caption`
    case 'add_emojis': return `Add emoji stickers to captions (density ${Math.round((c.density ?? 0.5) * 100)}%)`
    case 'add_hero_title': return `Title “${c.text}”${c.behind === 'object' ? ' behind an object' : c.behind === 'none' ? '' : ' behind the person'}`
    case 'add_screen_glow': return 'Add screen glow'
    case 'presenter_layout': return 'Screen + presenter layout'
    case 'set_keyframe': return `Keyframe ${c.prop} at ${c.at.toFixed(2)}s`
    case 'remove_keyframe': return `Remove ${c.prop} keyframe(s)`
    case 'set_chroma': return c.chroma ? `Green screen (${c.chroma.color})` : 'Remove green screen'
    case 'set_mask': return c.mask ? `Add a ${c.mask.shape} mask` : 'Remove mask'
    case 'set_backdrop': return c.settings ? 'Change the background' : 'Restore the original background'
    case 'add_adjustment': return c.region ? 'Add a blur area' : 'Add an adjustment layer'
    case 'set_region': return 'Edit the blur area'
    case 'speed_ramp': return `Speed ramp: ${SPEED_RAMPS[c.preset].label}`
    case 'insert_freeze': return `Freeze frame at ${c.at.toFixed(2)}s`
    case 'set_cue_emoji': return c.emoji ? `Emoji ${c.emoji} on a caption` : 'Remove emoji from a caption'
    case 'remove_silence': return `Remove silent sections${c.zoom && c.zoom > 1 ? ` + ${c.zoom}× jump-cut zoom` : ''}${c.sfx ? ` + “${c.sfx}” on cuts` : ''}`
  }
}
