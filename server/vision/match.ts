// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * "Match a reference look": derives per-channel tone curves that move the colour distribution of a clip
 * (exposure, white balance, contrast) towards that of a reference still — classic histogram specification,
 * smoothed and strength-limited so it behaves like a grade rather than a hard remap.
 */
import type { Point } from '../../shared/types'
import { contentBox, type Box } from './analysis'
import { spawn } from 'node:child_process'
import { FFMPEG } from '../ffmpeg'
import { rgbFrames } from './frames'

/** One decoded frame (works for images and videos). */
function stillRgb(src: string, at: number, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const c = spawn(FFMPEG, ['-hide_banner', '-v', 'error', '-nostdin', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    signal?.addEventListener('abort', () => c.kill('SIGKILL'), { once: true })
    c.stdout.on('data', (d) => chunks.push(d))
    c.on('error', reject)
    c.on('close', () => { const b = Buffer.concat(chunks); b.length >= W * H * 3 ? resolve(b.subarray(0, W * H * 3)) : reject(new Error('Could not decode a frame')) })
  })
}

const W = 256, H = 256 // frames are stretched to a square: only the colour distribution matters
type Hist = Float64Array[] // [r, g, b], 256 bins each

function histogram(frames: Buffer[], box?: Box): Hist {
  const h = [new Float64Array(256), new Float64Array(256), new Float64Array(256)]
  const b = box ?? { x0: 0, y0: 0, x1: W, y1: H }
  for (const f of frames) {
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
      const i = (y * W + x) * 3
      h[0][f[i]]++; h[1][f[i + 1]]++; h[2][f[i + 2]]++
    }
  }
  return h
}

const cdf = (h: Float64Array) => {
  const out = new Float64Array(256); let acc = 0
  const total = h.reduce((s, v) => s + v, 0) || 1
  for (let i = 0; i < 256; i++) { acc += h[i]; out[i] = acc / total }
  return out
}

/** LUT (0‥1 → 0‥1) mapping the source distribution onto the reference distribution. */
function specify(src: Float64Array, ref: Float64Array): Float64Array {
  const cs = cdf(src), cr = cdf(ref), lut = new Float64Array(256)
  let j = 0
  for (let i = 0; i < 256; i++) {
    while (j < 255 && cr[j] < cs[i] - 1e-9) j++
    // interpolate inside the reference bin for smoother output
    const prev = j > 0 ? cr[j - 1] : 0, span = cr[j] - prev
    lut[i] = (j + (span > 1e-9 ? Math.min(1, Math.max(0, (cs[i] - prev) / span)) : 0.5)) / 255
  }
  return lut
}

function smooth(lut: Float64Array, sigma: number): Float64Array {
  const r = Math.ceil(sigma * 3), k: number[] = []
  for (let i = -r; i <= r; i++) k.push(Math.exp(-(i * i) / (2 * sigma * sigma)))
  const out = new Float64Array(256)
  for (let i = 0; i < 256; i++) {
    let s = 0, w = 0
    for (let d = -r; d <= r; d++) {
      const idx = Math.min(255, Math.max(0, i + d)) // clamp-extend so the ends keep their value
      s += lut[idx] * k[d + r]; w += k[d + r]
    }
    out[i] = s / w
  }
  for (let i = 1; i < 256; i++) out[i] = Math.max(out[i], out[i - 1]) // monotone
  return out
}

export interface MatchResult { curves: { r: Point[]; g: Point[]; b: Point[] }; notes: string[]; stats: Record<string, number> }

export function curvesFromHistograms(src: Hist, ref: Hist, strength: number): MatchResult {
  const names = ['r', 'g', 'b'] as const
  const curves = { r: [] as Point[], g: [] as Point[], b: [] as Point[] }
  const shift: number[] = []
  const N = 16
  names.forEach((nm, c) => {
    const lut = smooth(specify(src[c], ref[c]), 7)
    let maxMove = 0, mean = 0
    for (let i = 0; i <= N; i++) {
      const x = i / N, idx = Math.round(x * 255)
      const y = Math.min(1, Math.max(0, x + (lut[idx] - x) * strength))
      curves[nm].push({ x, y: +y.toFixed(4) })
      maxMove = Math.max(maxMove, Math.abs(y - x)); mean += y - x
    }
    shift.push(mean / (N + 1))
  })
  const meanOf = (h: Hist) => h.map((c) => { let s = 0, t = 0; for (let i = 0; i < 256; i++) { s += i * c[i]; t += c[i] } return s / Math.max(1, t) / 255 })
  const ms = meanOf(src), mr = meanOf(ref)
  const luma = (m: number[]) => 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]
  const notes = [
    `Brightness: clip averages ${Math.round(luma(ms) * 100)}%, reference ${Math.round(luma(mr) * 100)}%.`,
    `Colour balance (R/G/B average): clip ${ms.map((v) => Math.round(v * 100)).join('/')} → reference ${mr.map((v) => Math.round(v * 100)).join('/')}.`,
    `Applied at ${Math.round(strength * 100)}% strength as smooth R/G/B curves (editable in Color → Curves).`,
  ]
  return { curves, notes, stats: { clipLuma: luma(ms), refLuma: luma(mr), shiftR: shift[0], shiftG: shift[1], shiftB: shift[2] } }
}

export async function matchLook(opts: { clip: { src: string; from: number; span: number; isImage: boolean }; ref: { src: string; at: number }; strength: number; signal?: AbortSignal }): Promise<MatchResult> {
  const clipFrames: Buffer[] = []
  if (opts.clip.isImage) clipFrames.push(await stillRgb(opts.clip.src, 0, opts.signal))
  else for await (const f of rgbFrames({ src: opts.clip.src, from: opts.clip.from, span: opts.clip.span, fps: Math.min(8, 10 / Math.max(1, opts.clip.span)), width: W, height: H, signal: opts.signal })) clipFrames.push(f)
  if (!clipFrames.length) throw new Error('Could not read frames from this clip')
  const refFrames = [await stillRgb(opts.ref.src, opts.ref.at, opts.signal).catch(() => { throw new Error('Could not read the reference image') })]
  const box = contentBox(clipFrames, W, H) // ignore black bars in the clip
  return curvesFromHistograms(histogram(clipFrames, box), histogram(refFrames), Math.min(1, Math.max(0, opts.strength)))
}
