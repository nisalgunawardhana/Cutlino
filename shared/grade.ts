// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Colour-grade maths shared by the live preview (SVG filters) and the FFmpeg export
 * (colorchannelmixer + curves + unsharp + vignette). Both consumers evaluate the *same*
 * compiled values, so the preview matches the render as closely as the two engines allow.
 *
 * Pipeline (display-referred, 0‥1):
 *   1. 3×3 matrix  — temperature, tint, saturation, vibrance, hue
 *   2. per-channel 1-D curves — exposure, black/white point, shadows, highlights, brightness,
 *      contrast, gamma, fade, lift/gamma/gain wheels, user master + R/G/B curves
 */
import type { ColorGrade, Point } from './types'

export const CURVE_SAMPLES = 33 // table size for SVG feComponentTransfer / FFmpeg curves points (≈ pchip)

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)

// ───────── monotone cubic (Fritsch–Carlson) through user points ─────────
export function monotoneCurve(points: Point[]): (x: number) => number {
  const pts = [{ x: 0, y: 0 }, ...points.filter((p) => p.x > 0 && p.x < 1), { x: 1, y: 1 }]
  // allow user-moved endpoints
  const first = points.find((p) => p.x <= 0)
  const last = points.find((p) => p.x >= 1)
  if (first) pts[0] = { x: 0, y: first.y }
  if (last) pts[pts.length - 1] = { x: 1, y: last.y }
  pts.sort((a, b) => a.x - b.x)
  const n = pts.length
  if (n === 2 && pts[0].y === 0 && pts[1].y === 1) return (x) => x
  const dx: number[] = [], dy: number[] = [], m: number[] = new Array(n).fill(0)
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1].x - pts[i].x; dy[i] = (pts[i + 1].y - pts[i].y) / (dx[i] || 1e-6) }
  m[0] = dy[0]; m[n - 1] = dy[n - 2]
  for (let i = 1; i < n - 1; i++) m[i] = dy[i - 1] * dy[i] <= 0 ? 0 : (dy[i - 1] + dy[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (dy[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / dy[i], b = m[i + 1] / dy[i], s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * dy[i]; m[i + 1] = t * b * dy[i] }
  }
  return (x: number) => {
    x = clamp01(x)
    let i = 0
    while (i < n - 2 && x > pts[i + 1].x) i++
    const h = dx[i] || 1e-6, t = (x - pts[i].x) / h, t2 = t * t, t3 = t2 * t
    const y = (2 * t3 - 3 * t2 + 1) * pts[i].y + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1].y + (t3 - t2) * h * m[i + 1]
    return clamp01(y)
  }
}

// ───────── 3×3 colour matrix ─────────
const LUMA = [0.2126, 0.7152, 0.0722]
type Mat3 = number[] // row-major 9

const mul3 = (a: Mat3, b: Mat3): Mat3 => {
  const o = new Array(9).fill(0)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c]
  return o
}
const IDENT: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

function saturationMatrix(s: number): Mat3 {
  const [lr, lg, lb] = LUMA
  const i = 1 - s
  return [lr * i + s, lg * i, lb * i, lr * i, lg * i + s, lb * i, lr * i, lg * i, lb * i + s]
}

function hueMatrix(deg: number): Mat3 {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  const [lr, lg, lb] = LUMA
  return [
    lr + c * (1 - lr) - s * lr, lg - c * lg - s * lg, lb - c * lb + s * (1 - lb),
    lr - c * lr + s * 0.143, lg + c * (1 - lg) + s * 0.14, lb - c * lb - s * 0.283,
    lr - c * lr - s * (1 - lr), lg - c * lg + s * lg, lb + c * (1 - lb) + s * lb,
  ]
}

export function gradeMatrix(g: ColorGrade): Mat3 {
  const warm = g.temperature
  // gains kept roughly luminance neutral
  const gr = 1 + 0.22 * warm - 0.05 * g.tint
  const gg = 1 - 0.14 * g.tint
  const gb = 1 - 0.22 * warm - 0.05 * g.tint
  let m: Mat3 = [gr, 0, 0, 0, gg, 0, 0, 0, gb]
  const sat = 1 + g.saturation + g.vibrance * 0.5
  if (Math.abs(sat - 1) > 1e-4) m = mul3(saturationMatrix(Math.max(0, sat)), m)
  if (Math.abs(g.hue) > 1e-3) m = mul3(hueMatrix(g.hue), m)
  return m.map((v) => clamp(v, -2, 2))
}

export const isIdentityMatrix = (m: Mat3) => m.every((v, i) => Math.abs(v - IDENT[i]) < 1e-3)

// ───────── tone curve ─────────
const bumpShadow = (x: number) => 6.75 * x * (1 - x) * (1 - x)
const bumpHigh = (x: number) => 6.75 * x * x * (1 - x)

export function toneCurveFn(g: ColorGrade, channel: 'r' | 'g' | 'b'): (x: number) => number {
  const master = monotoneCurve(g.curves.master)
  const user = monotoneCurve(g.curves[channel])
  const lift = g.wheels.lift[channel], gam = g.wheels.gamma[channel], gain = g.wheels.gain[channel]
  const expGain = Math.pow(2, g.exposure * 0.45)
  const bp = -g.blacks * 0.12
  const wp = 1 - g.whites * 0.15
  const k = 1 + g.contrast
  const gInv = 1 / (g.gamma * (1 + gam * 0.5))
  return (x0: number) => {
    let x = x0 * expGain
    x = (x - bp) / Math.max(0.2, wp - bp)
    x = clamp01(x)
    x += g.shadows * 0.25 * bumpShadow(x)
    x += g.highlights * 0.25 * bumpHigh(x)
    x += g.brightness * 0.3
    x = clamp01(x)
    x = 0.5 + (x - 0.5) * k
    x = clamp01(x)
    x = Math.pow(x, gInv)
    x = x * (1 + gain * 0.5) + lift * 0.25 * (1 - x)
    x = clamp01(x)
    if (g.fade > 0) x = g.fade * 0.18 + x * (1 - g.fade * 0.18)
    return user(master(clamp01(x)))
  }
}

export function sampleCurve(fn: (x: number) => number, n = CURVE_SAMPLES): number[] {
  return Array.from({ length: n }, (_, i) => clamp01(fn(i / (n - 1))))
}

export interface CompiledGrade {
  matrix: Mat3
  matrixIdentity: boolean
  curves: { r: number[]; g: number[]; b: number[] }
  curvesIdentity: boolean
  sharpness: number
  clarity: number
  vignette: number
  glow: number
  denoise: number
  lut: ColorGrade['lut']
  isNeutral: boolean
}

export function compileGrade(g: ColorGrade): CompiledGrade {
  const matrix = gradeMatrix(g)
  const r = sampleCurve(toneCurveFn(g, 'r')), gg = sampleCurve(toneCurveFn(g, 'g')), b = sampleCurve(toneCurveFn(g, 'b'))
  const idc = (arr: number[]) => arr.every((v, i) => Math.abs(v - i / (arr.length - 1)) < 0.002)
  const curvesIdentity = idc(r) && idc(gg) && idc(b)
  const matrixIdentity = isIdentityMatrix(matrix)
  return {
    matrix, matrixIdentity,
    curves: { r, g: gg, b }, curvesIdentity,
    sharpness: g.sharpness, clarity: g.clarity, vignette: g.vignette, glow: g.glow, denoise: g.denoise ?? 0, lut: g.lut,
    // denoise is export-only, so it does not make the live-preview filter non-neutral
    isNeutral: matrixIdentity && curvesIdentity && g.sharpness === 0 && g.clarity === 0 && g.vignette === 0 && g.glow === 0 && !g.lut,
  }
}

// ───────── FFmpeg serialisation ─────────
const f = (n: number, d = 4) => Number(n.toFixed(d)).toString()

/** Returns FFmpeg filter strings (in order) realising the grade, excluding LUT / glow (handled by caller). */
export function gradeToFfmpeg(g: ColorGrade): string[] {
  const c = compileGrade(g)
  const out: string[] = []
  // noise reduction first, so the later sharpening does not amplify noise
  if (c.denoise > 0.01) out.push(`hqdn3d=${f(8 * c.denoise, 2)}:${f(6 * c.denoise, 2)}:${f(12 * c.denoise, 2)}:${f(9 * c.denoise, 2)}`)
  if (!c.matrixIdentity) {
    const m = c.matrix
    out.push(`colorchannelmixer=rr=${f(m[0])}:rg=${f(m[1])}:rb=${f(m[2])}:gr=${f(m[3])}:gg=${f(m[4])}:gb=${f(m[5])}:br=${f(m[6])}:bg=${f(m[7])}:bb=${f(m[8])}`)
  }
  if (!c.curvesIdentity) {
    const idx = Array.from({ length: 17 }, (_, i) => Math.round((i * (CURVE_SAMPLES - 1)) / 16))
    const ser = (arr: number[]) => idx.map((i) => `${f(i / (CURVE_SAMPLES - 1))}/${f(arr[i])}`).join(' ')
    out.push(`curves=r='${ser(c.curves.r)}':g='${ser(c.curves.g)}':b='${ser(c.curves.b)}':interp=pchip`)
  }
  if (c.clarity > 0) out.push(`unsharp=lx=13:ly=13:la=${f(c.clarity * 0.9)}:cx=3:cy=3:ca=0`)
  if (c.sharpness > 0) out.push(`unsharp=lx=5:ly=5:la=${f(c.sharpness * 1.6)}:cx=3:cy=3:ca=0`)
  if (c.vignette > 0) out.push(`vignette=angle=${f(Math.max(Math.PI / 10, (1 - c.vignette * 0.8) * (Math.PI / 2)))}:mode=forward:eval=init`)
  return out
}

// ───────── Preview serialisation ─────────
export interface PreviewFilterSpec {
  /** feColorMatrix values (4×5, 20 numbers) or null */
  matrix: string | null
  tableR: string
  tableG: string
  tableB: string
  curves: boolean
  sharpen: number
  vignette: number
  clarity: number
  glow: number
  denoise: number
}
export function gradeToPreview(g: ColorGrade): PreviewFilterSpec {
  const c = compileGrade(g)
  const m = c.matrix
  return {
    matrix: c.matrixIdentity ? null : `${m[0]} ${m[1]} ${m[2]} 0 0  ${m[3]} ${m[4]} ${m[5]} 0 0  ${m[6]} ${m[7]} ${m[8]} 0 0  0 0 0 1 0`,
    tableR: c.curves.r.map((v) => v.toFixed(4)).join(' '),
    tableG: c.curves.g.map((v) => v.toFixed(4)).join(' '),
    tableB: c.curves.b.map((v) => v.toFixed(4)).join(' '),
    curves: !c.curvesIdentity,
    sharpen: c.sharpness,
    vignette: c.vignette,
    clarity: c.clarity,
    glow: c.glow,
    denoise: c.denoise,
  }
}

/**
 * Does this grade need the live-preview SVG filter? `detail` = also show the detail effects (noise reduction, sharpness,
 * clarity, glow), which are heavier to draw; with it off only colour is previewed (the export always applies everything).
 */
export function previewActive(g: ColorGrade, detail = true): boolean {
  const c = compileGrade(g)
  if (!c.matrixIdentity || !c.curvesIdentity) return true
  return detail && (c.sharpness > 0 || c.clarity > 0 || c.glow > 0 || c.denoise > 0)
}

/** Stable key for a grade so filters can be de-duplicated / memoised. */
export const gradeKey = (g: ColorGrade) => JSON.stringify([g.hsl ?? 0, g.denoise ?? 0, g.exposure, g.brightness, g.contrast, g.saturation, g.vibrance, g.temperature, g.tint, g.highlights, g.shadows, g.whites, g.blacks, g.gamma, g.fade, g.hue, g.sharpness, g.clarity, g.vignette, g.glow, g.wheels, g.curves, g.lut])
