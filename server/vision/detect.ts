// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Object / person detection with YOLOv10n (ONNX, NMS-free end-to-end output [1,300,6]). */
import { getSession, ort } from './ort'
import { rgbFrames } from './frames'

export const COCO = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush']
export const CATEGORY: Record<string, string> = {
  person: 'Human', cat: 'Animal', dog: 'Animal', bird: 'Animal', horse: 'Animal', sheep: 'Animal', cow: 'Animal', elephant: 'Animal', bear: 'Animal', zebra: 'Animal', giraffe: 'Animal',
  bicycle: 'Vehicle', car: 'Vehicle', motorcycle: 'Vehicle', airplane: 'Vehicle', bus: 'Vehicle', train: 'Vehicle', truck: 'Vehicle', boat: 'Vehicle',
}

export interface Detection { label: string; category: string; score: number; x: number; y: number; w: number; h: number } // normalised 0‥1 (x,y = top-left)
export interface FrameDetections { t: number; boxes: Detection[] }

const SIZE = 640

export async function detectFrames(o: { src: string; from: number; span: number; sampleFps: number; srcW: number; srcH: number; minScore?: number; signal?: AbortSignal; onProgress?: (p: number) => void }): Promise<FrameDetections[]> {
  const session = await getSession('yolov10n.onnx')
  const minScore = o.minScore ?? 0.35
  const out: FrameDetections[] = []
  const total = Math.max(1, Math.floor(o.span * o.sampleFps))
  const plane = SIZE * SIZE
  const input = new Float32Array(3 * plane)
  // letterbox geometry
  const scale = Math.min(SIZE / o.srcW, SIZE / o.srcH)
  const nw = o.srcW * scale, nh = o.srcH * scale
  const padX = (SIZE - nw) / 2, padY = (SIZE - nh) / 2
  let i = 0
  for await (const frame of rgbFrames({ src: o.src, from: o.from, span: o.span, fps: o.sampleFps, width: SIZE, height: SIZE, fit: 'letterbox', signal: o.signal })) {
    if (o.signal?.aborted) throw new Error('cancelled')
    for (let p = 0; p < plane; p++) { input[p] = frame[p * 3] / 255; input[plane + p] = frame[p * 3 + 1] / 255; input[2 * plane + p] = frame[p * 3 + 2] / 255 }
    const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
    const d = res[session.outputNames[0]].data as Float32Array
    const boxes: Detection[] = []
    for (let k = 0; k + 5 < d.length; k += 6) {
      const score = d[k + 4]
      if (score < minScore) continue
      const label = COCO[Math.round(d[k + 5])] ?? 'object'
      const x1 = Math.max(0, (d[k] - padX) / nw), y1 = Math.max(0, (d[k + 1] - padY) / nh)
      const x2 = Math.min(1, (d[k + 2] - padX) / nw), y2 = Math.min(1, (d[k + 3] - padY) / nh)
      if (x2 <= x1 || y2 <= y1) continue
      boxes.push({ label, category: CATEGORY[label] ?? 'Object', score, x: x1, y: y1, w: x2 - x1, h: y2 - y1 })
    }
    out.push({ t: i / o.sampleFps, boxes })
    i++
    o.onProgress?.(Math.min(1, i / total))
  }
  return out
}

/**
 * Pick the main subject (largest, most persistent person; falls back to any prominent object) and
 * produce smoothed centre keyframes. Also reports time ranges where the subject is out of frame.
 */
export type FollowSmoothing = 'calm' | 'normal' | 'snappy'
const SMOOTH: Record<FollowSmoothing, { dz: number; k: number }> = { calm: { dz: 0.07, k: 0.2 }, normal: { dz: 0.045, k: 0.35 }, snappy: { dz: 0.02, k: 0.55 } }

export function trackMainSubject(frames: FrameDetections[], opts: { span: number; smooth?: FollowSmoothing }) {
  const isFace = (b: Detection) => b.label === 'face'
  const isPerson = (b: Detection) => b.label === 'person'
  // prefer faces, then people, then anything prominent
  const pool = frames.some((f) => f.boxes.some(isFace)) ? isFace : frames.some((f) => f.boxes.some(isPerson)) ? isPerson : () => true
  type Pt = { t: number; cx: number; cy: number; w: number; h: number } | null
  const pts: Pt[] = []
  let last: { cx: number; cy: number; w: number; h: number } | null = null
  for (const f of frames) {
    const cands = f.boxes.filter(pool)
    let best: Detection | null = null
    if (cands.length) {
      best = cands.reduce((a, b) => {
        const sa = a.w * a.h * a.score, sb = b.w * b.h * b.score
        const da = last ? Math.hypot(a.x + a.w / 2 - last.cx, a.y + a.h / 2 - last.cy) : 0
        const db = last ? Math.hypot(b.x + b.w / 2 - last.cx, b.y + b.h / 2 - last.cy) : 0
        // continuity bonus: prefer the box closest to where the subject was
        return sb * (1 - Math.min(0.6, db * 1.2)) > sa * (1 - Math.min(0.6, da * 1.2)) ? b : a
      })
    }
    if (best) {
      // faces: the box centre; people: aim slightly above the box centre so the face stays in frame
      const cy = best.label === 'person' ? best.y + best.h * 0.38 : best.y + best.h / 2
      last = { cx: best.x + best.w / 2, cy, w: best.w, h: best.h }
      pts.push({ t: f.t, ...last })
    } else pts.push(null)
  }
  // fill gaps by holding the last known position; mark out-of-frame spans
  const outOfFrame: { start: number; end: number }[] = []
  let gapStart: number | null = null
  const filled: { t: number; cx: number; cy: number }[] = []
  let hold = pts.find((p) => p) ?? { t: 0, cx: 0.5, cy: 0.5, w: 0, h: 0 }
  frames.forEach((f, i) => {
    const p = pts[i]
    if (p) { hold = p; if (gapStart !== null) { if (f.t - gapStart >= 0.7) outOfFrame.push({ start: gapStart, end: f.t }); gapStart = null } }
    else if (gapStart === null) gapStart = f.t
    filled.push({ t: f.t, cx: hold.cx, cy: hold.cy })
  })
  if (gapStart !== null && opts.span - gapStart >= 0.7) outOfFrame.push({ start: gapStart, end: opts.span })
  // smooth: moving average + dead-zone (camera only moves when the subject leaves the comfort zone)
  const sm: { t: number; cx: number; cy: number }[] = []
  let camX = filled[0]?.cx ?? 0.5, camY = filled[0]?.cy ?? 0.5
  const { dz, k } = SMOOTH[opts.smooth ?? 'normal']
  for (let i = 0; i < filled.length; i++) {
    const win = filled.slice(Math.max(0, i - 2), i + 3)
    const mx = win.reduce((s, p) => s + p.cx, 0) / win.length, my = win.reduce((s, p) => s + p.cy, 0) / win.length
    if (Math.abs(mx - camX) > dz) camX += (mx - camX) * k
    if (Math.abs(my - camY) > dz) camY += (my - camY) * k
    sm.push({ t: filled[i].t, cx: camX, cy: camY })
  }
  const detected = pts.filter(Boolean).length
  return { keyframes: sm, outOfFrame, coverage: frames.length ? detected / frames.length : 0, subject: pool === isFace ? 'face' : pool === isPerson ? 'person' : 'object' }
}
