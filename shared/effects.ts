// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Effect maths shared by the live preview and the FFmpeg export, so both draw the same thing:
 * keyframes, chroma key, masks, per-colour (HSL) correction, cross-dissolves and clipboard helpers.
 */
import { clipEnd, findFreeStart, EPS } from './timeline'
import { uid } from './types'
import type { Chroma, Clip, ClipKeys, ColorGrade, HslBand, KeyProp, Keyframe, Mask, Project, Region } from './types'

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)

// ───────────────────────── keyframes ─────────────────────────
const SUB = 6
/** Eased keys as straight segments. Both renderers interpolate these linearly, so they agree exactly. */
export function densify(keys: Keyframe[]): { t: number; v: number }[] {
  const s = [...keys].sort((a, b) => a.t - b.t)
  const out: { t: number; v: number }[] = []
  s.forEach((k, i) => {
    out.push({ t: k.t, v: k.v })
    const next = s[i + 1]
    if (!next || !k.ease || next.t - k.t < 0.05) return
    for (let j = 1; j < SUB; j++) { const x = j / SUB; out.push({ t: k.t + (next.t - k.t) * x, v: k.v + (next.v - k.v) * x * x * (3 - 2 * x) }) }
  })
  return out
}
export function sampleAt(points: { t: number; v: number }[], t: number): number {
  if (t <= points[0].t) return points[0].v
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (t <= b.t) return a.v + (b.v - a.v) * ((t - a.t) / Math.max(EPS, b.t - a.t))
  }
  return points[points.length - 1].v
}
/** Value of an animated property at clip-local time `t`, or `fallback` when it is not animated. */
export function keyValue(c: Pick<Clip, 'keys'>, prop: KeyProp, t: number, fallback: number): number {
  const k = c.keys?.[prop]
  return k?.length ? sampleAt(densify(k), t) : fallback
}
export const baseValue = (c: Clip, prop: KeyProp) => (prop === 'volume' ? c.audio.volume : c.transform[prop])

/** Keys are in clip-local timeline seconds: when a clip's start moves by `off`, they move the other way. */
export function shiftKeys<C extends Pick<Clip, 'keys' | 'region'>>(c: C, off: number): C {
  if (!off || (!c.keys && !c.region)) return c
  const move = <T extends { t: number }>(list: T[]) => list.map((k) => ({ ...k, t: +(k.t - off).toFixed(4) }))
  return {
    ...c,
    keys: c.keys && (Object.fromEntries(Object.entries(c.keys).map(([p, l]) => [p, move(l!)])) as ClipKeys),
    region: c.region && { ...c.region, path: move(c.region.path) },
  }
}

/** Centre of a blur / pixelate region (fractions of the frame) at clip-local time `t`. */
export function regionAt(r: Region, t: number): { cx: number; cy: number } {
  return { cx: sampleAt(r.path.map((k) => ({ t: k.t, v: k.cx })), t), cy: sampleAt(r.path.map((k) => ({ t: k.t, v: k.cy })), t) }
}

// ───────────────────────── chroma key ─────────────────────────
/**
 * d = keyChannel − mean(other two). A pixel is fully removed when d ≥ similarity + softness and fully kept when
 * d ≤ similarity. Written as a linear row followed by a linear ramp because SVG filters and FFmpeg can both do that.
 */
export function chromaMath(c: Chroma) {
  const k = { red: 0, green: 1, blue: 2 }[c.color]
  const row = [0.5, 0.5, 0.5]
  row[k] = -1
  const soft = Math.max(0.01, c.softness)
  /** alpha = clip((raw − zero) / soft) where raw = 1 + row·rgb */
  return { k, row, soft, zero: 1 - c.similarity - soft }
}
/** 3×3 matrix (row-major) that replaces the key channel with the mean of the others; min() with the source removes spill. */
export function spillMatrix(c: Chroma): number[] {
  const k = { red: 0, green: 1, blue: 2 }[c.color]
  const m = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  for (let j = 0; j < 3; j++) m[k * 3 + j] = j === k ? 0 : 0.5
  return m
}

// ───────────────────────── mask ─────────────────────────
/** Coverage (0‥255) of the mask for a picture of w×h pixels. */
export function paintMask(m: Mask, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h)
  const cx = m.x * w, cy = m.y * h, rx = Math.max(1, (m.w * w) / 2), ry = Math.max(1, (m.h * h) / 2)
  const feather = Math.max(1, m.feather * Math.min(w, h))
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy
    /** signed distance to the edge in pixels, negative inside */
    const d = m.shape === 'rect'
      ? Math.max(Math.abs(dx) - rx, Math.abs(dy) - ry)
      : (Math.hypot(dx / rx, dy / ry) - 1) * Math.min(rx, ry)
    const a = clamp(0.5 - d / feather, 0, 1)
    out[i] = 255 * (m.invert ? 1 - a : a)
  }
  return out
}

// ───────────────────────── HSL (per colour) ─────────────────────────
export const HSL_BANDS: { id: HslBand; label: string; hue: number; css: string }[] = [
  { id: 'red', label: 'Red', hue: 0, css: '#e5484d' }, { id: 'orange', label: 'Orange / skin', hue: 30, css: '#f0883e' }, { id: 'yellow', label: 'Yellow', hue: 60, css: '#e8d44d' },
  { id: 'green', label: 'Green', hue: 120, css: '#46a758' }, { id: 'aqua', label: 'Aqua', hue: 180, css: '#2bb8c4' }, { id: 'blue', label: 'Blue', hue: 240, css: '#4c6ef5' },
  { id: 'purple', label: 'Purple', hue: 275, css: '#8e4ec6' }, { id: 'magenta', label: 'Magenta', hue: 320, css: '#d6409f' },
]
export const hasHsl = (g: ColorGrade) => !!g.hsl && Object.values(g.hsl).some((v) => v && (v.h || v.s || v.l))

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (!d) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return [f(0), f(8), f(4)]
}

export const LUT_SIZE = 33
/** 3-D lookup table (red changes fastest, as in .cube files), values 0‥1. */
export function hslLut(g: ColorGrade, size = LUT_SIZE): Float32Array {
  const bands = HSL_BANDS.map((b) => ({ hue: b.hue, v: g.hsl?.[b.id] ?? { h: 0, s: 0, l: 0 } }))
  const out = new Float32Array(size ** 3 * 3)
  let i = 0
  for (let bi = 0; bi < size; bi++) for (let gi = 0; gi < size; gi++) for (let ri = 0; ri < size; ri++) {
    const rgb: [number, number, number] = [ri / (size - 1), gi / (size - 1), bi / (size - 1)]
    const [h, s, l] = rgbToHsl(...rgb)
    let j = 0
    while (j < bands.length - 1 && h >= bands[j + 1].hue) j++
    const a = bands[j], b = bands[(j + 1) % bands.length]
    const x = (h - a.hue) / (((b.hue - a.hue + 360) % 360) || 360)
    const mix = (key: 'h' | 's' | 'l') => a.v[key] + (b.v[key] - a.v[key]) * x
    // greys have no hue of their own, so the adjustment fades out with saturation
    const w = clamp(s * 4, 0, 1)
    const next = hslToRgb((h + mix('h') * 30 * w + 360) % 360, clamp(s * (1 + mix('s') * w), 0, 1), clamp(l + mix('l') * 0.25 * w, 0, 1))
    out[i++] = next[0]; out[i++] = next[1]; out[i++] = next[2]
  }
  return out
}
export function cubeText(lut: Float32Array, size = LUT_SIZE): string {
  const lines = [`LUT_3D_SIZE ${size}`]
  for (let i = 0; i < lut.length; i += 3) lines.push(`${lut[i].toFixed(5)} ${lut[i + 1].toFixed(5)} ${lut[i + 2].toFixed(5)}`)
  return lines.join('\n') + '\n'
}

// ───────────────────────── cross-dissolve ─────────────────────────
/**
 * A “dissolve” on a clip's start keeps the clip before it on screen underneath while the new one fades in.
 * The outgoing clip runs on into its unused footage (the export holds the last frame when there is none),
 * and the two sounds cross-fade. The project itself is not changed.
 */
export function applyDissolves(clips: Clip[]): (Clip & { holdTail?: number })[] {
  const incoming = clips.filter((c) => c.transitionIn?.type === 'dissolve')
  if (!incoming.length) return clips
  const out = new Map<string, Clip & { holdTail?: number }>(clips.map((c) => [c.id, c]))
  for (const b of incoming) {
    const a = clips.find((c) => c.id !== b.id && c.trackId === b.trackId && Math.abs(clipEnd(c) - b.start) < 0.05)
    if (!a) continue
    const d = Math.min(b.transitionIn!.duration, b.duration)
    const cur = out.get(a.id)!, inc = out.get(b.id)!
    out.set(a.id, { ...cur, duration: cur.duration + d, holdTail: d, transitionOut: null, audio: { ...cur.audio, fadeOut: d } })
    out.set(b.id, { ...inc, audio: { ...inc.audio, fadeIn: Math.max(inc.audio.fadeIn, d) } })
  }
  return clips.map((c) => out.get(c.id)!)
}

// ───────────────────────── speed ramps ─────────────────────────
export const SPEED_RAMPS = {
  'ramp-up': { label: 'Ramp up', speeds: [0.5, 0.65, 0.85, 1, 1.3, 1.7, 2.2, 3] },
  'ramp-down': { label: 'Ramp down', speeds: [3, 2.2, 1.7, 1.3, 1, 0.85, 0.65, 0.5] },
  hero: { label: 'Hero (fast · slow · fast)', speeds: [2.5, 1.8, 0.8, 0.45, 0.45, 0.8, 1.8, 2.5] },
  bullet: { label: 'Bullet (slow · fast · slow)', speeds: [0.5, 0.8, 1.8, 3, 3, 1.8, 0.8, 0.5] },
} as const
export type SpeedRampId = keyof typeof SPEED_RAMPS

// ───────────────────────── clipboard ─────────────────────────
/** Pastes copies with their spacing kept, the earliest at `at`; a busy track pushes a copy to the next free spot. */
export function pasteClips(p: Project, clips: Clip[], at: number): { project: Project; ids: string[] } {
  if (!clips.length) return { project: p, ids: [] }
  const t0 = Math.min(...clips.map((c) => c.start))
  const groups = new Map<string, string>()
  let out = p
  const ids: string[] = []
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    const kind = c.type === 'audio' ? 'audio' : 'video'
    const track = out.tracks.find((t) => t.id === c.trackId && t.kind === kind && !t.locked) ?? out.tracks.find((t) => t.kind === kind && !t.locked)
    if (!track) continue
    if (c.group && !groups.has(c.group)) groups.set(c.group, uid('grp'))
    const copy: Clip = { ...structuredClone(c), id: uid('clp'), trackId: track.id, start: findFreeStart(out, track.id, at + c.start - t0, c.duration), group: c.group ? groups.get(c.group)! : null, layout: null }
    ids.push(copy.id)
    out = { ...out, mediaIds: copy.mediaId && !out.mediaIds.includes(copy.mediaId) ? [...out.mediaIds, copy.mediaId] : out.mediaIds, clips: [...out.clips, copy] }
  }
  return { project: out, ids }
}

/** Copies the look, movement and sound settings of one clip onto others (not its footage or timing). */
export function pasteEffects(p: Project, from: Clip, ids: string[]): Project {
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (!ids.includes(c.id) || c.id === from.id) return c
      const picture = c.type !== 'audio' && from.type !== 'audio'
      const sound = (c.type === 'audio' || c.type === 'video') && (from.type === 'audio' || from.type === 'video')
      return {
        ...c,
        ...(picture ? structuredClone({ transform: from.transform, grade: from.grade, blur: from.blur, chroma: from.chroma ?? null, mask: from.mask ?? null, frame: from.frame ?? null, transitionIn: from.transitionIn, transitionOut: from.transitionOut }) : {}),
        ...(sound ? { audio: { ...from.audio, muted: c.audio.muted, role: c.audio.role } } : {}),
        keys: from.keys && structuredClone(from.keys),
      }
    }),
  }
}
