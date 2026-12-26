// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Decorative frames around a clip. One pixel painter is used by both the preview and the export, so they match exactly. */
export const FRAME_STYLES = ['border', 'window', 'phone', 'card', 'gradient', 'glow'] as const
export type FrameStyle = (typeof FRAME_STYLES)[number]

/**
 * inner: corner radius the picture itself is rounded to. over: painted on top of the picture instead of under it.
 * spin: degrees per second the colours travel round.
 */
export interface FrameGeometry { width: number; height: number; left: number; top: number; right: number; bottom: number; radius: number; inner: number; over: boolean; spin: number }

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)

/** Size of the framed picture for a `w`×`h` clip. The clip sits at (left, top). */
export function frameGeometry(style: FrameStyle, w: number, h: number): FrameGeometry {
  const s = Math.min(w, h)
  if (style === 'glow') return { width: w, height: h, left: 0, top: 0, right: 0, bottom: 0, radius: 0, inner: 0, over: true, spin: 60 }
  if (style === 'card' || style === 'gradient') {
    const b = even(s * (style === 'card' ? 0.032 : 0.022)), inner = Math.round(s * (style === 'card' ? 0.09 : 0.07))
    return { width: w + b * 2, height: h + b * 2, left: b, top: b, right: b, bottom: b, radius: inner + b, inner, over: false, spin: style === 'gradient' ? 45 : 0 }
  }
  const b = even(s * (style === 'border' ? 0.025 : style === 'window' ? 0.016 : 0.045))
  const top = style === 'window' ? even(s * 0.08) : style === 'phone' ? even(b * 1.8) : b
  // radius stays under 3.4 × bezel, so the clip's square corners never poke out of the rounded frame
  const radius = style === 'border' ? b * 2 : b * 3
  return { width: w + b * 2, height: h + top + b, left: b, top, right: b, bottom: b, radius, inner: 0, over: false, spin: 0 }
}

export function paintFrame(style: FrameStyle, w: number, h: number): { geo: FrameGeometry; rgba: Uint8ClampedArray<ArrayBuffer> } {
  const geo = frameGeometry(style, w, h)
  const { width: W, height: H, radius: R, top } = geo
  const rgba = new Uint8ClampedArray(W * H * 4)
  if (style === 'glow') return { geo, rgba: paintGlow(W, H, rgba) }
  const body = style === 'card' ? [234, 244, 255] : style === 'border' ? [255, 255, 255] : style === 'window' ? [43, 45, 54] : [12, 12, 14]
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // distance outside the rounded rectangle → 1px anti-aliased edge
      const dx = Math.max(R - (x + 0.5), x + 0.5 - (W - R), 0), dy = Math.max(R - (y + 0.5), y + 0.5 - (H - R), 0)
      const a = dx && dy ? Math.min(1, Math.max(0, R - Math.hypot(dx, dy) + 0.5)) : 1
      const i = (y * W + x) * 4
      const c = style === 'gradient' ? spectrum(Math.atan2(y - H / 2, x - W / 2)) : body
      rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = Math.round(a * 255)
    }
  }
  const dot = (cx: number, cy: number, r: number, c: number[]) => {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const a = Math.min(1, Math.max(0, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5))
      if (!a || x < 0 || y < 0 || x >= W || y >= H) continue
      const i = (y * W + x) * 4
      for (let k = 0; k < 3; k++) rgba[i + k] = rgba[i + k] * (1 - a) + c[k] * a
    }
  }
  if (style === 'window') {
    const r = top * 0.17
    ;[[255, 95, 87], [254, 188, 46], [40, 200, 64]].forEach((c, k) => dot(geo.left + top * 0.45 + k * r * 3.2, top / 2, r, c))
  }
  if (style === 'phone') {
    const r = top * 0.22
    for (let x = W / 2 - top; x <= W / 2 + top; x += r / 2) dot(x, top / 2, r, [52, 54, 60])
  }
  return { geo, rgba }
}

/** Soft assistant-style colours round a circle: blue, violet, pink, orange and back. */
const STOPS = [[64, 156, 255], [168, 110, 255], [255, 92, 170], [255, 160, 72], [64, 210, 255], [64, 156, 255]]
function spectrum(angle: number): number[] {
  const at = ((angle / (Math.PI * 2) + 1) % 1) * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(at)), f = at - i
  return STOPS[i].map((v, k) => v + (STOPS[i + 1][k] - v) * f)
}

/** Light along the edges of the picture, strongest at the rim and fading inwards. */
function paintGlow(W: number, H: number, rgba: Uint8ClampedArray<ArrayBuffer>) {
  const s = Math.min(W, H), R = s * 0.09, soft = s * 0.035, line = Math.max(2, s * 0.006)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // distance inwards from a rounded rectangle that follows the picture's edge
      const qx = Math.abs(x + 0.5 - W / 2) - (W / 2 - R), qy = Math.abs(y + 0.5 - H / 2) - (H / 2 - R)
      const d = Math.max(0, R - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0))
      if (d > soft * 4) continue
      const i = (y * W + x) * 4, c = spectrum(Math.atan2((y - H / 2) / H, (x - W / 2) / W))
      const core = Math.max(0, 1 - d / line)
      for (let k = 0; k < 3; k++) rgba[i + k] = c[k] + (255 - c[k]) * core * 0.6
      rgba[i + 3] = Math.round(255 * Math.min(1, core + 0.85 * Math.exp(-d / soft)))
    }
  }
  return rgba
}

/** One byte per pixel: opaque inside a rectangle with rounded corners. */
export function roundedAlpha(w: number, h: number, r: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.max(r - (x + 0.5), x + 0.5 - (w - r), 0), dy = Math.max(r - (y + 0.5), y + 0.5 - (h - r), 0)
    out[y * w + x] = Math.round((dx && dy ? Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5)) : 1) * 255)
  }
  return out
}
