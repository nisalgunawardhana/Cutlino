// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Short-form and YouTube building blocks used by the Viral toolkit: hero titles, screen glow, presenter layout. */
import { mainTrackId } from './magnet'
import { fitFontSize } from './textfit'
import { clipEnd, splitClipAt, wouldOverlap } from './timeline'
import { defaultTextStyle, newClip, uid, type Clip, type MediaAsset, type Project, type TextStyle, type Track } from './types'

export const TITLE_STYLES = [
  { id: 'stack', label: 'Stacked', sample: ['If', 'the', 'VIDEOS'], accent: '#f4e541' },
  { id: 'mega', label: 'Giant word', sample: ['FOCUS'], accent: '#ffffff' },
  { id: 'glow', label: 'Glow', sample: ['SECRET'], accent: '#a78bfa' },
  { id: 'outline', label: 'Comic outline', sample: ['WAIT!'], accent: '#ffd400' },
  { id: 'sinhala', label: 'සිංහල', sample: ['බලන්න'], accent: '#ffd400' },
] as const
export type TitleStyleId = (typeof TITLE_STYLES)[number]['id']
export const TITLE_IDS = TITLE_STYLES.map((t) => t.id) as [TitleStyleId, ...TitleStyleId[]]

export const HERO = 'Hero · '
export const GLOW = 'Screen glow'
export const OBJECT = 'Object cover'

const refSize = (p: Project) => { const k = Math.min(p.settings.width, p.settings.height) / 1080; return { w: p.settings.width / k, h: p.settings.height / k } }

/** A video track above the main one with room for [start, end); a new top track when there is none. */
function freeTrack(p: Project, start: number, duration: number, name = 'Titles', after?: string): { p: Project; trackId: string } {
  const from = p.tracks.findIndex((t) => t.id === (after ?? mainTrackId(p)))
  const free = p.tracks.slice(from + 1).find((t) => t.kind === 'video' && !t.locked && !t.hidden && !t.id.startsWith('adj') && !wouldOverlap(p, t.id, start, duration))
  if (free) return { p, trackId: free.id }
  const track: Track = { id: uid('v'), kind: 'video', name, muted: false, hidden: false, locked: false }
  return { p: { ...p, tracks: [...p.tracks, track] }, trackId: track.id }
}

interface Line { content: string; size: number; color: string; x: number; y: number }

/** Where each word of a title goes. Sizes are px at the 1080 reference, positions are fractions of the frame. */
export function titleLines(p: Project, text: string, style: TitleStyleId, color?: string): { lines: Line[]; look: Partial<TextStyle> } {
  const { w: W, h: H } = refSize(p)
  const accent = color ?? TITLE_STYLES.find((t) => t.id === style)!.accent
  const words = text.trim().split(/\s+/).filter(Boolean)
  const vertical = H > W
  const y = vertical ? -0.27 : -0.22
  const base: Partial<TextStyle> = { outlineWidth: 0, shadow: 4, lineSpacing: 1 }
  if (style === 'stack' && words.length > 1) {
    // the longest word is the hero; the words around it sit small, in the accent colour, above its two ends
    const hero = words.reduce((a, b) => (b.length > a.length ? b : a))
    const at = words.indexOf(hero)
    const size = fitFontSize(hero, 'Archivo Black', W, vertical ? 340 : 300, 0.95, true)
    const width = size * 0.68 * [...hero].length
    const small = Math.round(size * 0.48)
    const before = words.slice(0, at).join(' '), after = words.slice(at + 1).join(' ')
    // with words on one side only, they are still shared between the two ends
    const rest = before && after ? [] : (before || after).split(' ')
    const top = before && after ? [before, after] : rest.length > 1 ? [rest.slice(0, Math.ceil(rest.length / 2)).join(' '), rest.slice(Math.ceil(rest.length / 2)).join(' ')] : rest
    const lines: Line[] = top.map((content, i) => {
      const own = small * 0.55 * [...content].length
      const side = top.length === 1 ? (before ? -1 : 1) : i === 0 ? -1 : 1
      return { content, size: small, color: accent, x: (side * Math.max(0, width - own)) / 2 / W, y: y - (size * 0.6) / H }
    })
    lines.push({ content: hero.toLocaleUpperCase(), size, color: '#ffffff', x: 0, y })
    return { lines, look: { ...base, shadow: 2, font: 'Archivo Black', weight: 400 } }
  }
  const joined = words.join(' ')
  const looks: Record<TitleStyleId, Partial<TextStyle>> = {
    stack: { ...base, font: 'Archivo Black', weight: 400 },
    mega: { ...base, font: 'Anton', weight: 400, uppercase: true },
    glow: { ...base, font: 'Bebas Neue', weight: 400, uppercase: true, shadow: 0, glow: 46, glowColor: accent },
    outline: { ...base, font: 'Bangers', weight: 400, uppercase: true, outlineColor: '#111111', outlineWidth: 12 },
    sinhala: { ...base, font: 'Noto Sans Sinhala', weight: 800, outlineColor: '#000000', outlineWidth: 5 },
  }
  const look = looks[style]
  // two short lines fill a tall frame better than one thin one
  const content = vertical && words.length > 2 ? `${words.slice(0, Math.ceil(words.length / 2)).join(' ')}\n${words.slice(Math.ceil(words.length / 2)).join(' ')}` : joined
  const size = fitFontSize(content, look.font!, W, vertical ? 320 : 300, 0.95, !!look.uppercase)
  return { lines: [{ content, size, color: style === 'glow' ? '#ffffff' : style === 'mega' || style === 'sinhala' ? color ?? '#ffffff' : accent, x: 0, y }], look }
}

export const removeHero = (p: Project, start: number): Project => ({ ...p, clips: p.clips.filter((c) => !((c.name.startsWith(HERO) || c.name.startsWith('Hook · ')) && Math.abs(c.start - start) < 0.5)) })

export function heroTitle(p0: Project, o: { text: string; style: TitleStyleId; start: number; duration: number; behind: boolean; color?: string }): Project {
  let p = removeHero(p0, o.start)
  const { lines, look } = titleLines(p, o.text, o.style, o.color)
  for (const [i, line] of lines.entries()) {
    const free = freeTrack(p, o.start, o.duration)
    p = free.p
    const clip = newClip({
      trackId: free.trackId, type: 'text', name: `${HERO}${line.content.replace('\n', ' ').slice(0, 20)}`, start: o.start, duration: o.duration,
      text: { content: line.content, style: { ...defaultTextStyle(), ...look, size: line.size, color: line.color }, animation: i === lines.length - 1 ? 'pop' : 'fade' },
      behind: o.behind ? { outline: 0, color: '#ffffff' } : null,
    })
    clip.transform = { ...clip.transform, x: line.x, y: line.y }
    p = { ...p, clips: [...p.clips, clip] }
  }
  return p
}

/** Splits main-track pictures at `a` and `b` and returns the ids of the pieces between them. */
function isolate(p: Project, a: number, b: number): { p: Project; inside: string[] } {
  const main = mainTrackId(p)
  const inside: string[] = []
  const clips = p.clips.flatMap((c) => {
    if (c.trackId !== main || (c.type !== 'video' && c.type !== 'image') || clipEnd(c) <= a + 0.05 || c.start >= b - 0.05) return [c]
    let pieces = [c]
    for (const at of [a, b]) pieces = pieces.flatMap((x) => splitClipAt(x, at) ?? [x])
    for (const x of pieces) if (x.start >= a - 0.05 && clipEnd(x) <= b + 0.05) inside.push(x.id)
    return pieces
  })
  return { p: { ...p, clips }, inside }
}

/**
 * Puts a title behind an object: the title goes over the video, and a masked copy of the video goes over the title.
 * The mask is a shape the user fits around the object, so it suits a still object and camera.
 */
export function behindObject(p0: Project, o: { text: string; style: TitleStyleId; start: number; duration: number; color?: string }): Project {
  const main = mainTrackId(p0)
  const source = p0.clips.filter((c) => c.trackId === main && (c.type === 'video' || c.type === 'image') && clipEnd(c) > o.start + 0.05 && c.start < o.start + o.duration - 0.05)
  if (!source.length) throw new Error('There is no video on the main track here')
  let p = heroTitle({ ...p0, clips: p0.clips.filter((c) => !(c.name === OBJECT && Math.abs(c.start - o.start) < 0.5)) }, { ...o, behind: false })
  const titleTop = Math.max(...p.clips.filter((c) => c.name.startsWith(HERO)).map((c) => p.tracks.findIndex((t) => t.id === c.trackId)))
  const free = freeTrack(p, o.start, o.duration, 'Object', p.tracks[titleTop]?.id)
  p = free.p
  const copies = source.flatMap((c) => {
    let piece = c
    if (piece.start < o.start - 0.05) piece = splitClipAt(piece, o.start)?.[1] ?? piece
    if (clipEnd(piece) > o.start + o.duration + 0.05) piece = splitClipAt(piece, o.start + o.duration)?.[0] ?? piece
    return [{ ...structuredClone(piece), id: uid('clp'), trackId: free.trackId, name: OBJECT, group: null, transitionIn: null, transitionOut: null, audio: { ...piece.audio, muted: true }, mask: { shape: 'rect' as const, x: 0.5, y: 0.7, w: 0.5, h: 0.55, feather: 0.01, invert: false } }]
  })
  return { ...p, clips: [...p.clips, ...copies] }
}

export function screenGlow(p0: Project, start: number, duration: number): Project {
  const p = { ...p0, clips: p0.clips.filter((c) => !(c.name === GLOW && c.start < start + duration && clipEnd(c) > start)) }
  // an empty adjustment layer on the very top, so the light goes over everything except text
  const track: Track = p.tracks.find((t) => t.id.startsWith('adj_glow')) ?? { id: uid('adj_glow'), kind: 'video', name: 'Glow', muted: false, hidden: false, locked: false }
  const clip = newClip({ trackId: track.id, type: 'adjustment', name: GLOW, start, duration, frame: 'glow' })
  return { ...p, tracks: p.tracks.includes(track) ? p.tracks : [...p.tracks, track], clips: [...p.clips, clip] }
}

/**
 * Screen recording with the presenter beside it in a rounded card (below it on a tall frame), on a soft gradient.
 * `camera` is the clip of the person, on a track above the screen recording.
 */
export function presenterLayout(p0: Project, camera: string, media: Record<string, MediaAsset | undefined>): Project {
  const cam = p0.clips.find((c) => c.id === camera)
  const main = mainTrackId(p0)
  if (!cam || cam.type !== 'video' || cam.trackId === main) throw new Error('Select your camera video on a track above the screen recording')
  const { width: W, height: H } = p0.settings
  const tall = H > W
  const src = media[cam.mediaId ?? ''] ?? p0.settings
  const sw = src.width || W, sh = src.height || H
  const want = tall ? 0.9 : 0.6 // card shape, width ÷ height
  const crop = { l: 0, t: 0, r: 0, b: 0 }
  if (sw / sh > want) crop.l = crop.r = (1 - (want * sh) / sw) / 2
  else crop.t = crop.b = (1 - sw / sh / want) / 2
  const cw = sw * (1 - crop.l - crop.r), ch = sh * (1 - crop.t - crop.b)
  const contain = Math.min(W / cw, H / ch)
  const scale = (H * (tall ? 0.4 : 0.72)) / (ch * contain)
  const wf = (cw * contain * scale) / W, hf = (ch * contain * scale) / H
  const at = tall ? { x: 0, y: 0.47 - hf / 2 } : { x: 0.47 - wf / 2, y: 0.07 }
  const a = cam.start, b = clipEnd(cam)
  const cut = isolate(p0, a, b)
  if (!cut.inside.length) throw new Error('Put the screen recording on the main track under the camera video')
  let p = cut.p
  p = {
    ...p,
    clips: p.clips.map((c) => {
      if (c.id === camera) return { ...c, frame: 'card' as const, reframe: null, layout: null, transform: { ...c.transform, crop, fit: 'contain' as const, scale, x: at.x, y: at.y, rotation: 0 } }
      if (cut.inside.includes(c.id)) return { ...c, reframe: null, transform: { ...c.transform, fit: 'contain' as const, scale: tall ? 1 : 0.84, x: tall ? 0 : -0.055, y: tall ? -0.2 : -0.01 } }
      return c
    }),
  }
  // the gradient needs a track under the screen recording
  const mainAt = p.tracks.findIndex((t) => t.id === main)
  let under = p.tracks.slice(0, mainAt).find((t) => t.kind === 'video' && !wouldOverlap(p, t.id, a, b - a))
  if (!under) {
    under = { id: uid('v'), kind: 'video', name: 'Backdrop', muted: false, hidden: false, locked: false }
    const tracks = [...p.tracks]
    tracks.splice(mainAt, 0, under)
    p = { ...p, tracks }
  }
  const bg = newClip({ trackId: under.id, type: 'background', name: 'Presenter backdrop', start: a, duration: b - a, background: { kind: 'gradient', from: '#4fc3f7', to: '#c7e9ff', angle: 160 } })
  return { ...p, clips: [...p.clips, bg] }
}

/** Finishing touches a style pack can ask for, on the main video. */
export function packExtras(p: Project, o: { punch?: boolean; dissolve?: boolean; voiceEq?: boolean; cover?: boolean }): Project {
  const main = mainTrackId(p)
  const ids = p.clips.filter((c) => c.trackId === main && c.type === 'video').sort((a, b) => a.start - b.start).map((c) => c.id)
  return {
    ...p,
    clips: p.clips.map((c): Clip => {
      const i = ids.indexOf(c.id)
      if (i < 0) return c
      let next = c
      if (o.cover) next = { ...next, transform: { ...next.transform, fit: 'cover' } }
      if (o.punch && !next.keys?.scale && next.duration > 0.5) {
        const s = next.transform.scale, to = +(s * 1.08).toFixed(3)
        next = { ...next, keys: { ...next.keys, scale: [{ t: 0, v: i % 2 ? to : s, ease: true }, { t: Math.min(next.duration, i % 2 ? next.duration : 0.4), v: i % 2 ? s : to, ease: true }] } }
      }
      if (o.dissolve && i > 0) next = { ...next, transitionIn: { type: 'dissolve', duration: Math.min(0.4, next.duration / 2) } }
      if (o.voiceEq) next = { ...next, audio: { ...next.audio, eq: { low: -2, mid: 1, high: 3 } } }
      return next
    }),
  }
}
