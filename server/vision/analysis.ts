// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { ColorGrade } from '../../shared/types'
import { FFMPEG, run } from '../ffmpeg'
import { rgbFrames } from './frames'

// ───────────────────────── scene changes ─────────────────────────
export async function detectScenes(src: string, from: number, span: number, threshold = 0.32, signal?: AbortSignal): Promise<number[]> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-ss', String(from), '-t', String(span), '-i', src, '-an', '-vf', `scale=320:-2,select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], { signal })
  const times: number[] = []
  for (const line of r.stderr.split('\n')) { const m = line.match(/pts_time:([\d.]+)/); if (m) times.push(parseFloat(m[1])) }
  return times.filter((t) => t > 0.3 && t < span - 0.3)
}

// ───────────────────────── silence ─────────────────────────
export async function detectSilence(src: string, from: number, span: number, minSilence: number, thresholdDb: number, signal?: AbortSignal): Promise<{ start: number; end: number }[]> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-ss', String(from), '-t', String(span), '-i', src, '-vn', '-af', `silencedetect=noise=${thresholdDb}dB:d=${minSilence}`, '-f', 'null', '-'], { signal })
  const out: { start: number; end: number }[] = []
  let cur: number | null = null
  for (const line of r.stderr.split('\n')) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/), e = line.match(/silence_end:\s*([\d.]+)/)
    if (s) cur = Math.max(0, parseFloat(s[1]))
    if (e && cur !== null) { out.push({ start: cur, end: Math.min(span, parseFloat(e[1])) }); cur = null }
  }
  if (cur !== null) out.push({ start: cur, end: span })
  return out
}

// ───────────────────────── auto enhance ─────────────────────────
const lumaOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b // works on 0‥1 or 0‥255 inputs alike

export interface FrameStats { meanLuma: number; p2: number; p98: number; meanSat: number; neutral: { r: number; g: number; b: number } | null; skin: { fraction: number; hue: number; luma: number } | null }

export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Bounding box of real picture content, ignoring letterbox / pillarbox black bars (checked across all sampled frames). */
export function contentBox(frames: Buffer[], w: number, h: number): Box {
  const col = new Float32Array(w), row = new Float32Array(h)
  for (const f of frames) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (lumaOf(f[i], f[i + 1], f[i + 2]) > 14) { col[x]++; row[y]++ }
    }
  }
  const nF = frames.length
  const xs = [...col.keys()].filter((x) => col[x] / (nF * h) > 0.04), ys = [...row.keys()].filter((y) => row[y] / (nF * w) > 0.04)
  if (!xs.length || !ys.length) return { x0: 0, y0: 0, x1: w, y1: h }
  const box = { x0: xs[0], x1: xs[xs.length - 1] + 1, y0: ys[0], y1: ys[ys.length - 1] + 1 }
  return (box.x1 - box.x0) * (box.y1 - box.y0) < w * h * 0.1 ? { x0: 0, y0: 0, x1: w, y1: h } : box
}

export function analyseFrame(rgb: Buffer, w = 0, box?: Box): FrameStats {
  if (box && w) {
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0
    const crop = Buffer.allocUnsafe(bw * bh * 3)
    for (let y = 0; y < bh; y++) rgb.copy(crop, y * bw * 3, ((y + box.y0) * w + box.x0) * 3, ((y + box.y0) * w + box.x1) * 3)
    return analyseFrame(crop)
  }
  const n = rgb.length / 3
  const hist = new Uint32Array(256)
  let sumL = 0, sumS = 0, midCount = 0
  let nr = 0, ng = 0, nb = 0, nc = 0
  let skinN = 0, skinHue = 0, skinL = 0
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3] / 255, g = rgb[i * 3 + 1] / 255, b = rgb[i * 3 + 2] / 255
    const l = lumaOf(r, g, b)
    hist[Math.min(255, (l * 255) | 0)]++
    sumL += l
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    const s = mx === 0 ? 0 : (mx - mn) / mx
    if (l > 0.15 && l < 0.85) { sumS += s; midCount++ }
    if (l > 0.2 && l < 0.8 && s < 0.28) { nr += r; ng += g; nb += b; nc++ }
    // skin: YCbCr box (works across skin tones) + hue sanity
    const cb = 128 + (-0.168736 * r - 0.331264 * g + 0.5 * b) * 255, cr = 128 + (0.5 * r - 0.418688 * g - 0.081312 * b) * 255
    if (cb > 77 && cb < 127 && cr > 133 && cr < 173 && l > 0.18 && r > g && g > b * 0.9) {
      skinN++; skinL += l
      const d = mx - mn || 1e-6
      let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
      h *= 60; if (h < 0) h += 360
      skinHue += h
    }
  }
  const pct = (p: number) => { let acc = 0; const t = p * n; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= t) return i / 255 } return 1 }
  return {
    meanLuma: sumL / n, p2: pct(0.02), p98: pct(0.98), meanSat: midCount ? sumS / midCount : 0.3,
    neutral: nc > n * 0.02 ? { r: nr / nc, g: ng / nc, b: nb / nc } : null,
    skin: skinN > n * 0.015 ? { fraction: skinN / n, hue: skinHue / skinN, luma: skinL / skinN } : null,
  }
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)

export async function autoEnhance(src: string, from: number, span: number, signal?: AbortSignal): Promise<{ grade: Partial<ColorGrade>; notes: string[]; stats: Record<string, number> }> {
  const samples = 8
  const raw: Buffer[] = []
  for await (const f of rgbFrames({ src, from, span, fps: Math.min(8, samples / Math.max(0.5, span)), width: 320, height: 180, signal })) raw.push(f)
  if (!raw.length) throw new Error('Could not read frames from this clip')
  const box = contentBox(raw, 320, 180)
  const stats = raw.map((f) => analyseFrame(f, 320, box))
  const meanLuma = avg(stats.map((s) => s.meanLuma)), p2 = avg(stats.map((s) => s.p2)), p98 = avg(stats.map((s) => s.p98)), meanSat = avg(stats.map((s) => s.meanSat))
  const skinFrames = stats.filter((s) => s.skin)
  const skin = skinFrames.length >= stats.length / 3 ? { hue: avg(skinFrames.map((s) => s.skin!.hue)), luma: avg(skinFrames.map((s) => s.skin!.luma)), fraction: avg(skinFrames.map((s) => s.skin!.fraction)) } : null
  const neutral = stats.filter((s) => s.neutral)
  const grade: Partial<ColorGrade> = {}
  const notes: string[] = []

  // exposure — aim for mean luma ≈ 0.46 (≈0.55 on skin when a face is visible)
  const target = skin ? 0.5 * 0.46 + 0.5 * (skin.luma < 0.5 ? 0.46 + (0.5 - skin.luma) * 0.5 : 0.46) : 0.46
  const refLuma = skin ? 0.5 * meanLuma + 0.5 * (skin.luma * 0.8) : meanLuma
  const expo = clamp(Math.log2(target / Math.max(0.05, refLuma)) / 0.45 * 0.8, -1.2, 1.2)
  if (Math.abs(expo) > 0.08) { grade.exposure = +expo.toFixed(2); notes.push(`Exposure ${expo > 0 ? '+' : ''}${expo.toFixed(2)} — frames averaged ${Math.round(meanLuma * 100)}% brightness (target ${Math.round(target * 100)}%).`) }

  // dynamic range → contrast / highlights / shadows
  const range = p98 - p2
  if (range < 0.72) { grade.contrast = +clamp((0.82 - range) * 0.9, 0, 0.35).toFixed(2); notes.push(`Contrast +${grade.contrast} — flat tonal range (${Math.round(p2 * 100)}–${Math.round(p98 * 100)}%).`) }
  else if (range > 0.97 && meanLuma > 0.35) { grade.contrast = -0.06 }
  if (p98 > 0.965) { grade.highlights = -0.25; notes.push('Highlights −0.25 — bright areas close to clipping.') }
  if (meanLuma < 0.32 || p2 < 0.025) { grade.shadows = +clamp(0.15 + (0.35 - meanLuma) * 0.8, 0.1, 0.4).toFixed(2) as number; notes.push(`Shadows +${grade.shadows} — dark areas are underexposed.`) }

  // white balance — gray-world on near-neutral mid-tones, damped
  if (neutral.length >= stats.length / 3) {
    const r = avg(neutral.map((s) => s.neutral!.r)), g = avg(neutral.map((s) => s.neutral!.g)), b = avg(neutral.map((s) => s.neutral!.b))
    const temp = clamp(-(r - b) / Math.max(0.05, g) * 0.9, -0.35, 0.35), tint = clamp(((g / Math.max(0.05, (r + b) / 2)) - 1) * 1.4, -0.25, 0.25)
    if (Math.abs(temp) > 0.04) { grade.temperature = +temp.toFixed(2); notes.push(`White balance ${temp > 0 ? 'warmer' : 'cooler'} (${temp > 0 ? '+' : ''}${temp.toFixed(2)}) — neutral areas leaned ${temp > 0 ? 'blue' : 'orange'}.`) }
    if (Math.abs(tint) > 0.04) { grade.tint = +tint.toFixed(2); notes.push(`Tint ${tint > 0 ? '+' : ''}${tint.toFixed(2)} — corrected a ${tint > 0 ? 'green' : 'magenta'} cast.`) }
  }

  // skin tone: gentle hue nudge toward natural range
  if (skin) {
    if (skin.hue < 11) { grade.temperature = +clamp((grade.temperature ?? 0) + 0.05, -0.4, 0.4).toFixed(2); notes.push(`Skin tones were slightly red (hue ${skin.hue.toFixed(0)}°) — nudged toward natural.`) }
    else if (skin.hue > 32) { grade.temperature = +clamp((grade.temperature ?? 0) - 0.05, -0.4, 0.4).toFixed(2); notes.push(`Skin tones were slightly yellow (hue ${skin.hue.toFixed(0)}°) — nudged toward natural.`) }
  }

  // saturation — protect skin by limiting boost when a face is present
  const satWant = (0.4 / Math.max(0.05, meanSat) - 1) * 0.5
  const sat = clamp(satWant, -0.2, skin ? 0.12 : 0.3)
  if (Math.abs(sat) > 0.04) { grade.saturation = +sat.toFixed(2); notes.push(`Saturation ${sat > 0 ? '+' : ''}${sat.toFixed(2)}${skin ? ' (limited to protect skin tones)' : ''}.`) }
  if (!skin && meanSat < 0.35) grade.vibrance = 0.12
  grade.sharpness = 0.12

  if (!notes.length) notes.push('This clip is already well balanced — only light sharpening was added.')
  return { grade, notes, stats: { meanLuma, p2, p98, meanSat, skinFraction: skin?.fraction ?? 0 } }
}
