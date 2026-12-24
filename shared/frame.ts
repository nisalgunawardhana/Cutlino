/** Decorative frames around a clip. One pixel painter is used by both the preview and the export, so they match exactly. */
export const FRAME_STYLES = ['border', 'window', 'phone'] as const
export type FrameStyle = (typeof FRAME_STYLES)[number]

export interface FrameGeometry { width: number; height: number; left: number; top: number; right: number; bottom: number; radius: number }

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)

/** Size of the framed picture for a `w`×`h` clip. The clip sits at (left, top). */
export function frameGeometry(style: FrameStyle, w: number, h: number): FrameGeometry {
  const s = Math.min(w, h)
  const b = even(s * (style === 'border' ? 0.025 : style === 'window' ? 0.016 : 0.045))
  const top = style === 'window' ? even(s * 0.08) : style === 'phone' ? even(b * 1.8) : b
  // radius stays under 3.4 × bezel, so the clip's square corners never poke out of the rounded frame
  const radius = style === 'border' ? b * 2 : b * 3
  return { width: w + b * 2, height: h + top + b, left: b, top, right: b, bottom: b, radius }
}

export function paintFrame(style: FrameStyle, w: number, h: number): { geo: FrameGeometry; rgba: Uint8ClampedArray<ArrayBuffer> } {
  const geo = frameGeometry(style, w, h)
  const { width: W, height: H, radius: R, top } = geo
  const rgba = new Uint8ClampedArray(W * H * 4)
  const body = style === 'border' ? [255, 255, 255] : style === 'window' ? [43, 45, 54] : [12, 12, 14]
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // distance outside the rounded rectangle → 1px anti-aliased edge
      const dx = Math.max(R - (x + 0.5), x + 0.5 - (W - R), 0), dy = Math.max(R - (y + 0.5), y + 0.5 - (H - R), 0)
      const a = dx && dy ? Math.min(1, Math.max(0, R - Math.hypot(dx, dy) + 0.5)) : 1
      const i = (y * W + x) * 4
      rgba[i] = body[0]; rgba[i + 1] = body[1]; rgba[i + 2] = body[2]; rgba[i + 3] = Math.round(a * 255)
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
