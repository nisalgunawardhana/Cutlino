// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Lights drawn on the background only, behind the cut-out person. One pixel painter makes a light-on-black
 * picture that both the preview and the export "screen" over the background, so they match.
 * The picture has the shape of the source footage; the lights are placed inside the part of it that is on screen.
 */
import type { Clip, Light, LightKind } from './types'

export const LIGHT_KINDS: { value: LightKind; label: string }[] = [
  { value: 'strip', label: 'LED strip' }, { value: 'ring', label: 'Neon ring' }, { value: 'frame', label: 'LED border' },
  { value: 'hexagons', label: 'Hexagon panels' }, { value: 'glow', label: 'Soft glow' }, { value: 'beam', label: 'Spot beam' }, { value: 'bokeh', label: 'Bokeh lights' },
]

const BASE: Record<LightKind, Light> = {
  strip: { kind: 'strip', color: '#ff2bd6', intensity: 1, x: 0.12, y: 0.5, size: 0.8, thickness: 0.3, angle: 90 },
  ring: { kind: 'ring', color: '#22d3ee', intensity: 1, x: 0.5, y: 0.38, size: 0.8, thickness: 0.3, angle: 0 },
  frame: { kind: 'frame', color: '#8b5cf6', intensity: 0.9, x: 0.5, y: 0.5, size: 0.92, thickness: 0.25, angle: 0 },
  hexagons: { kind: 'hexagons', color: '#34d399', intensity: 0.9, x: 0.2, y: 0.24, size: 0.45, thickness: 0.3, angle: 0 },
  glow: { kind: 'glow', color: '#ff8a3d', intensity: 0.8, x: 0.85, y: 0.55, size: 0.7, thickness: 0.5, angle: 0 },
  beam: { kind: 'beam', color: '#fff1cc', intensity: 0.7, x: 0.5, y: 0, size: 1, thickness: 0.4, angle: 0 },
  bokeh: { kind: 'bokeh', color: '#ffd27a', intensity: 0.8, x: 0.5, y: 0.5, size: 0.4, thickness: 0.5, angle: 0 },
}
export const newLight = (kind: LightKind, over: Partial<Light> = {}): Light => ({ ...BASE[kind], ...over })

/** Ready-made set-ups: one click puts several lights in place. */
export const LIGHT_LOOKS: { id: string; label: string; lights: Light[] }[] = [
  { id: 'duo', label: 'Pink & blue strips', lights: [newLight('strip', { x: 0.1 }), newLight('strip', { x: 0.9, color: '#2f8bff' })] },
  { id: 'gaming', label: 'Gaming room', lights: [newLight('hexagons', { color: '#a855f7' }), newLight('strip', { x: 0.5, y: 0.9, angle: 0, color: '#22d3ee' }), newLight('glow', { color: '#2f5bff', x: 0.9, y: 0.4 })] },
  { id: 'halo', label: 'Neon halo', lights: [newLight('ring')] },
  { id: 'studio', label: 'Warm studio', lights: [newLight('glow', { x: 0.88, y: 0.4 }), newLight('glow', { x: 0.1, y: 0.65, color: '#ffc46b', intensity: 0.6 }), newLight('bokeh', { intensity: 0.45 })] },
  { id: 'stage', label: 'Stage beams', lights: [newLight('beam', { x: 0.15, angle: -20, color: '#60a5fa' }), newLight('beam', { x: 0.85, angle: 20, color: '#f472b6' })] },
  { id: 'border', label: 'LED border', lights: [newLight('frame')] },
  { id: 'party', label: 'Party bokeh', lights: [newLight('bokeh', { color: '#ff5ca8' }), newLight('bokeh', { color: '#5ac8ff', x: 0.62, y: 0.42, size: 0.3 })] },
]

export interface Area { x: number; y: number; w: number; h: number }

/** The part of the source picture (fractions) that ends up on screen: after the user crop, then cover fit or reframe. */
export function visibleArea(c: Clip, srcW: number, srcH: number, W: number, H: number): Area {
  const { l, t, r, b } = c.transform.crop
  const keepW = Math.max(0.05, 1 - l - r), keepH = Math.max(0.05, 1 - t - b)
  const rx = W / (srcW * keepW), ry = H / (srcH * keepH)
  let kx: number, ky: number, cx = l + keepW / 2, cy = t + keepH / 2
  if (c.reframe) {
    // the window moves; the lights stay put in the room, around where it spends its time
    kx = ky = Math.max(rx, ry) * c.reframe.zoom
    const keys = c.reframe.keyframes
    cx = l + (keys.reduce((s, k) => s + k.cx, 0) / keys.length) * keepW
    cy = t + (keys.reduce((s, k) => s + k.cy, 0) / keys.length) * keepH
  } else {
    if (c.transform.fit === 'fill') { kx = rx; ky = ry } else kx = ky = c.transform.fit === 'cover' ? Math.max(rx, ry) : Math.min(rx, ry)
    kx *= c.transform.scale; ky *= c.transform.scale
  }
  const w = Math.min(keepW, W / (kx * srcW)), h = Math.min(keepH, H / (ky * srcH))
  return { w, h, x: Math.min(Math.max(cx - w / 2, l), l + keepW - w), y: Math.min(Math.max(cy - h / 2, t), t + keepH - h) }
}

/** The size the light picture is painted at; lights are soft, so it need not be full resolution. */
export function lightSize(srcW: number, srcH: number, max: number) {
  const k = Math.min(1, max / Math.max(srcW, srcH))
  return { w: Math.max(2, Math.round(srcW * k)), h: Math.max(2, Math.round(srcH * k)) }
}

const rgb = (hex: string) => {
  const h = /^#[0-9a-f]{6}/i.test(hex) ? hex.slice(1, 7) : 'ffffff'
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
}

/** repeatable scatter for the bokeh dots */
const noise = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v) }

const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(px - ax - dx * t, py - ay - dy * t)
}

/** How strongly a light reaches a pixel: `glow` is coloured, `core` is the near-white tube or lamp itself. */
type Field = (px: number, py: number) => [glow: number, core: number]

function field(light: Light, a: Area): Field {
  const unit = Math.min(a.w, a.h)
  const x = a.x + light.x * a.w, y = a.y + light.y * a.h
  const rad = (light.angle * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad)
  const thick = unit * (0.003 + light.thickness * 0.018), halo = unit * (0.025 + light.thickness * 0.09)
  const tube = (d: number): [number, number] => [Math.exp(-d / halo) * 0.85, Math.max(0, Math.min(1, thick - d + 0.5))]

  if (light.kind === 'strip') {
    const half = (light.size * (Math.abs(cos) * a.w + Math.abs(sin) * a.h)) / 2
    return (px, py) => tube(segment(px, py, x - cos * half, y - sin * half, x + cos * half, y + sin * half))
  }
  if (light.kind === 'ring') {
    const r = (light.size * unit) / 2
    return (px, py) => tube(Math.abs(Math.hypot(px - x, py - y) - r))
  }
  if (light.kind === 'frame') {
    const hw = (light.size * a.w) / 2, hh = (light.size * a.h) / 2
    return (px, py) => {
      const qx = Math.abs(px - x) - hw, qy = Math.abs(py - y) - hh
      return tube(Math.abs(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0)))
    }
  }
  if (light.kind === 'hexagons') {
    const r = light.size * unit * 0.22, step = r * Math.sqrt(3) * 1.04
    const cells = [[0, 0], [1, 0], [0.5, 0.866], [-0.5, 0.866], [1.5, -0.866]].map(([u, v]) => [x + (u * cos - v * sin) * step, y + (u * sin + v * cos) * step])
    const corners = [0, 1, 2, 3, 4, 5].map((i) => { const t = rad + (i * Math.PI) / 3 + Math.PI / 6; return [Math.cos(t) * r * 0.92, Math.sin(t) * r * 0.92] })
    const edges = cells.flatMap(([cx, cy]) => corners.map((p, i) => { const q = corners[(i + 1) % 6]; return [cx + p[0], cy + p[1], cx + q[0], cy + q[1]] }))
    return (px, py) => {
      let d = Infinity
      for (const e of edges) d = Math.min(d, segment(px, py, e[0], e[1], e[2], e[3]))
      return tube(d)
    }
  }
  if (light.kind === 'glow') {
    const r = Math.max(1, light.size * unit)
    return (px, py) => { const d = Math.hypot(px - x, py - y) / r; return [d < 1 ? (1 - d) ** (1 + (1 - light.thickness) * 2) : 0, 0] }
  }
  if (light.kind === 'beam') {
    const length = Math.max(1, light.size * a.h), spread = 0.06 + light.thickness * 0.4
    return (px, py) => {
      // angle 0 points straight down
      const along = -(px - x) * sin + (py - y) * cos, across = (px - x) * cos + (py - y) * sin
      if (along <= 0 || along >= length) return [0, 0]
      const u = Math.abs(across) / (unit * 0.025 + along * spread)
      return [u < 1 ? (1 - u * u) * (1 - along / length) : 0, 0]
    }
  }
  const dots = Array.from({ length: 34 }, (_, i) => ({
    x: a.x + noise(i, 1) * a.w + (light.x - 0.5) * a.w, y: a.y + noise(i, 2) * a.h + (light.y - 0.5) * a.h,
    r: unit * light.size * (0.03 + noise(i, 3) * 0.12), a: 0.25 + noise(i, 4) * 0.75,
  }))
  const soft = 0.12 + light.thickness * 0.8
  return (px, py) => {
    let v = 0
    for (const o of dots) {
      const d = Math.hypot(px - o.x, py - o.y) / o.r
      if (d < 1) v = 1 - (1 - v) * (1 - o.a * Math.min(1, (1 - d) / soft))
    }
    return [v, 0]
  }
}

/** Light on black, `channels` bytes a pixel (3 = rgb for FFmpeg, 4 = rgba for a canvas). */
export function paintLights(lights: Light[], w: number, h: number, area: Area, channels: 3 | 4): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * channels)
  const a = { x: area.x * w, y: area.y * h, w: area.w * w, h: area.h * h }
  const all = lights.map((l) => ({ at: field(l, a), color: rgb(l.color), intensity: l.intensity }))
  const keep = [1, 1, 1]
  for (let py = 0, i = 0; py < h; py++) {
    for (let px = 0; px < w; px++, i += channels) {
      keep[0] = keep[1] = keep[2] = 1 // how much darkness is left: lights add up like a screen blend
      for (const l of all) {
        const [glow, core] = l.at(px + 0.5, py + 0.5)
        if (glow <= 0 && core <= 0) continue
        for (let k = 0; k < 3; k++) {
          const v = l.color[k] * glow + (l.color[k] + (1 - l.color[k]) * 0.75 - l.color[k] * glow) * core
          keep[k] *= 1 - Math.min(1, v * l.intensity)
        }
      }
      for (let k = 0; k < 3; k++) out[i + k] = (1 - keep[k]) * 255
      if (channels === 4) out[i + 3] = 255
    }
  }
  return out
}
