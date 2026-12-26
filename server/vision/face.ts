// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Face detection with YuNet (OpenCV Zoo, ONNX, 230 KB). Output boxes use the same shape as the YOLO person detector so tracking code is shared. */
import { getSession, ort, modelAvailable } from './ort'
import { rgbFrames } from './frames'
import type { Detection, FrameDetections } from './detect'

const SIZE = 640
export const faceModelAvailable = () => modelAvailable('yunet.onnx')

interface Box { x1: number; y1: number; x2: number; y2: number; score: number }
const iou = (a: Box, b: Box) => {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1), h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
  if (w <= 0 || h <= 0) return 0
  const i = w * h
  return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i)
}

/** Decodes YuNet's multi-stride outputs into boxes in the 640×640 input space. Exported for testing. */
export function decodeYunet(out: Record<string, { data: Float32Array | ArrayLike<number> }>, minScore = 0.6, nmsIou = 0.3): Box[] {
  const boxes: Box[] = []
  for (const stride of [8, 16, 32]) {
    const cls = out[`cls_${stride}`].data, obj = out[`obj_${stride}`].data, bb = out[`bbox_${stride}`].data
    const cols = SIZE / stride, n = cols * cols
    for (let i = 0; i < n; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i] as number)) * Math.min(1, Math.max(0, obj[i] as number)))
      if (score < minScore) continue
      const r = Math.floor(i / cols), c = i % cols
      const cx = (c + (bb[i * 4] as number)) * stride, cy = (r + (bb[i * 4 + 1] as number)) * stride
      const w = Math.exp(bb[i * 4 + 2] as number) * stride, h = Math.exp(bb[i * 4 + 3] as number) * stride
      boxes.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2, score })
    }
  }
  boxes.sort((a, b) => b.score - a.score)
  const keep: Box[] = []
  for (const b of boxes) if (keep.every((k) => iou(k, b) < nmsIou)) keep.push(b)
  return keep
}

export async function detectFaces(o: { src: string; from: number; span: number; sampleFps: number; srcW: number; srcH: number; minScore?: number; signal?: AbortSignal; onProgress?: (p: number) => void }): Promise<FrameDetections[]> {
  const session = await getSession('yunet.onnx')
  const frames: FrameDetections[] = []
  const total = Math.max(1, Math.floor(o.span * o.sampleFps))
  const plane = SIZE * SIZE
  const input = new Float32Array(3 * plane)
  const scale = Math.min(SIZE / o.srcW, SIZE / o.srcH)
  const nw = o.srcW * scale, nh = o.srcH * scale
  const padX = (SIZE - nw) / 2, padY = (SIZE - nh) / 2
  let i = 0
  for await (const frame of rgbFrames({ src: o.src, from: o.from, span: o.span, fps: o.sampleFps, width: SIZE, height: SIZE, fit: 'letterbox', signal: o.signal })) {
    if (o.signal?.aborted) throw new Error('cancelled')
    // YuNet expects BGR, 0‥255, planar
    for (let p = 0; p < plane; p++) { input[p] = frame[p * 3 + 2]; input[plane + p] = frame[p * 3 + 1]; input[2 * plane + p] = frame[p * 3] }
    const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
    const dets: Detection[] = decodeYunet(res as never, o.minScore ?? 0.6).map((b) => {
      const x1 = Math.max(0, (b.x1 - padX) / nw), y1 = Math.max(0, (b.y1 - padY) / nh), x2 = Math.min(1, (b.x2 - padX) / nw), y2 = Math.min(1, (b.y2 - padY) / nh)
      return { label: 'face', category: 'Human', score: b.score, x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
    }).filter((d) => d.w > 0.01 && d.h > 0.01)
    frames.push({ t: i / o.sampleFps, boxes: dets })
    i++
    o.onProgress?.(Math.min(1, i / total))
  }
  return frames
}
