// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** FFmpeg filter fragments for keying, masks, backgrounds, adjustment areas and animation. Each mirrors the preview. */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromaMath, cubeText, densify, hasHsl, hslLut, paintMask, sampleAt, spillMatrix } from '../../shared/effects'
import { gradeToFfmpeg } from '../../shared/grade'
import type { Chroma, Clip, Keyframe, Mask } from '../../shared/types'

const n = (x: number, d = 4) => Number(x.toFixed(d)).toString()
export const even = (x: number) => Math.max(2, Math.round(x / 2) * 2)

/** piecewise-linear ffmpeg expression over `t` */
export function lerpExpr(points: { t: number; v: number }[]): string {
  if (points.length === 1) return n(points[0].v, 5)
  let expr = n(points[points.length - 1].v, 5)
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i], b = points[i + 1]
    const dt = Math.max(1e-3, b.t - a.t)
    expr = `if(lt(t,${n(b.t, 3)}),${n(a.v, 5)}+(${n(b.v - a.v, 5)})*(t-${n(a.t, 3)})/${n(dt, 3)},${expr})`
  }
  return `if(lt(t,${n(points[0].t, 3)}),${n(points[0].v, 5)},${expr})`
}
/** Keys → expression, with clip time `t` starting at `offset` and each value passed through `map`. */
export const keyExpr = (keys: Keyframe[], offset = 0, map: (v: number) => number = (v) => v) =>
  lerpExpr(densify(keys).map((k) => ({ t: k.t + offset, v: map(k.v) })))

export function chromaFilters(c: Chroma, L: string): string {
  const m = chromaMath(c)
  const sm = spillMatrix(c)
  const names = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb']
  const key = `format=gbrap,colorchannelmixer=aa=1:ar=${m.row[0]}:ag=${m.row[1]}:ab=${m.row[2]},lutrgb=a='clip((val-255*${n(m.zero)})/${n(m.soft)},0,255)'`
  if (!c.spill) return `{in}${key},format=rgba{out}`
  return `{in}${key},split[${L}_s1][${L}_s2];[${L}_s2]colorchannelmixer=${names.map((k, i) => `${k}=${sm[i]}`).join(':')}[${L}_s3];[${L}_s1][${L}_s3]blend=all_mode=darken,format=rgba{out}`
}

/** A still grey picture, given to FFmpeg as a raw file. */
export function grayInput(jobDir: string, name: string, pixels: Uint8ClampedArray, w: number, h: number, fps: number, duration: number): string[] {
  writeFileSync(resolve(jobDir, name), pixels)
  return ['-stream_loop', '-1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-framerate', String(fps), '-t', n(duration, 3), '-i', name]
}
export const maskPixels = (m: Mask, w: number, h: number) => paintMask(m, w, h)

/** Per-colour correction as a LUT file in the job folder; returns its filter, or null when unused. */
export function hslFilter(c: Pick<Clip, 'grade'>, jobDir: string, name: string): string | null {
  if (!hasHsl(c.grade)) return null
  writeFileSync(resolve(jobDir, name), cubeText(hslLut(c.grade)))
  return `lut3d=file=${name}:interp=trilinear`
}

export const hasColorWork = (c: Clip) => gradeToFfmpeg(c.grade).length > 0 || !!c.grade.lut || c.grade.glow > 0

/** Opacity cannot be written as a time expression, so one command per frame drives `colorchannelmixer`. */
export function opacityCommands(keys: Keyframe[], name: string, duration: number, fps: number, jobDir: string, file: string): string {
  const points = densify(keys)
  const lines: string[] = []
  let last = -1
  for (let i = 0; i <= Math.ceil(duration * fps); i++) {
    const v = +Math.max(0, Math.min(1, sampleAt(points, i / fps))).toFixed(3)
    if (v !== last) lines.push(`${n(Math.max(0, i / fps - 0.5 / fps), 4)} ${name} aa ${v};`)
    last = v
  }
  writeFileSync(resolve(jobDir, file), lines.join('\n') + '\n')
  return `sendcmd=f=${file},colorchannelmixer@${name}=aa=${n(Math.max(0, Math.min(1, points[0].v)), 3)}`
}
