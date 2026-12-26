// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * AI background removal.
 *
 * Model: Robust Video Matting (RVM, ONNX) when installed, else MODNet. RVM remembers earlier frames, so it keeps to the
 * person (chairs, plants and other still objects are left out), does not flicker and is several times faster.
 * Each frame is matted at reduced resolution. Two artefacts are produced:
 *   • cutout.webm — VP9 + alpha (+ audio) for live preview, small enough to play in real time
 *   • matte.mp4  — 8-bit grayscale matte; the exporter scales it up to the original media (alphamerge)
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'
import { FFMPEG } from '../ffmpeg'
import { lowerPriority } from '../system'
import { getSession, modelAvailable, ort } from './ort'
import { rgbFrames } from './frames'

export interface BgRemoveOptions {
  src: string; from: number; span: number; fps: number; srcW: number; srcH: number; hasAudio: boolean
  outDir: string; signal?: AbortSignal; onProgress?: (p: number, msg: string) => void
}

export const MATTING_MODELS = ['rvm.onnx', 'modnet.onnx']
export const mattingAvailable = () => MATTING_MODELS.some(modelAvailable)
/** long side of the preview cut-out: two video streams have to decode in real time in the browser */
const PREVIEW_MAX = 1280
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
const snap32 = (n: number) => Math.max(256, Math.round(n / 32) * 32)

export async function removeBackground(o: BgRemoveOptions): Promise<{ previewPath: string; mattePath: string; frames: number; model: string }> {
  const recurrent = modelAvailable('rvm.onnx')
  const session = await getSession(recurrent ? 'rvm.onnx' : 'modnet.onnx')
  const aspect = o.srcW / o.srcH
  // keep the long side ≤ 768 for speed; both models are fully convolutional so any multiple of 32 works
  let mw: number, mh: number
  if (aspect >= 1) { mw = snap32(768); mh = snap32(768 / aspect) } else { mh = snap32(768); mw = snap32(768 * aspect) }
  const k = Math.min(1, PREVIEW_MAX / Math.max(o.srcW, o.srcH))
  const pw = even(o.srcW * k), ph = even(o.srcH * k)
  const previewPath = resolve(o.outDir, 'cutout.webm'), mattePath = resolve(o.outDir, 'matte.mp4')
  const span = o.span
  const total = Math.max(1, Math.round(span * o.fps))

  // encoder: source + matte (raw gray from stdin) → cutout.webm + matte.mp4
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-y',
    '-ss', String(o.from), '-t', String(span), '-i', o.src,
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${mw}x${mh}`, '-r', String(o.fps), '-i', 'pipe:0',
    '-filter_complex', `[0:v]fps=${o.fps},scale=${pw}:${ph}:flags=bicubic,format=yuv420p[v];[1:v]format=gray,split[m1][m2];[m1]scale=${pw}:${ph}:flags=bicubic[a];[v][a]alphamerge[fg]`,
    '-map', '[fg]', ...(o.hasAudio ? ['-map', '0:a:0', '-c:a', 'libopus', '-b:a', '96k'] : []),
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '26', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', '-g', '15', previewPath,
    '-map', '[m2]', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '10', '-preset', 'veryfast', '-movflags', '+faststart', mattePath]
  const enc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] })
  lowerPriority(enc.pid)
  let encErr = ''
  enc.stderr.on('data', (d) => (encErr += d))
  const encDone = new Promise<number>((r) => enc.on('close', (c) => r(c ?? -1)))
  enc.stdin.on('error', () => { /* handled by exit code */ })
  const killEnc = () => enc.kill('SIGKILL')
  o.signal?.addEventListener('abort', killEnc, { once: true })

  let prev: Float32Array | null = null
  let state = Array.from({ length: 4 }, () => new ort.Tensor('float32', new Float32Array(1), [1, 1, 1, 1]))
  const ratio = new ort.Tensor('float32', Float32Array.of(0.5), [1])
  let n = 0
  const plane = mw * mh
  const input = new Float32Array(3 * plane)
  try {
    for await (const frame of rgbFrames({ src: o.src, from: o.from, span, fps: o.fps, width: mw, height: mh, signal: o.signal })) {
      if (o.signal?.aborted) throw new Error('cancelled')
      // HWC uint8 → CHW float: RVM wants 0‥1, MODNet −1‥1
      const mid = recurrent ? 0 : 127.5, range = recurrent ? 255 : 127.5
      for (let i = 0; i < plane; i++) {
        input[i] = (frame[i * 3] - mid) / range
        input[plane + i] = (frame[i * 3 + 1] - mid) / range
        input[2 * plane + i] = (frame[i * 3 + 2] - mid) / range
      }
      const src = new ort.Tensor('float32', input, [1, 3, mh, mw])
      let m: Float32Array
      if (recurrent) {
        const out = await session.run({ src, r1i: state[0], r2i: state[1], r3i: state[2], r4i: state[3], downsample_ratio: ratio }, ['pha', 'r1o', 'r2o', 'r3o', 'r4o'])
        state = [out.r1o, out.r2o, out.r3o, out.r4o] as typeof state
        m = out.pha.data as Float32Array
      } else {
        const out = await session.run({ [session.inputNames[0]]: src })
        m = out[session.outputNames[0]].data as Float32Array
      }
      // gentle levels; MODNet also needs motion-adaptive temporal smoothing (RVM is already stable)
      let diff = 0
      if (prev && !recurrent) { for (let i = 0; i < plane; i += 7) diff += Math.abs(m[i] - prev[i]); diff /= plane / 7 }
      const keep = prev && !recurrent ? Math.min(0.62, 0.62 * Math.exp(-diff * 14)) : 0
      const cur = new Float32Array(plane)
      const bytes = Buffer.allocUnsafe(plane)
      for (let i = 0; i < plane; i++) {
        let v = prev ? prev[i] * keep + m[i] * (1 - keep) : m[i]
        cur[i] = v
        v = (v - 0.03) / 0.94
        bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0
      }
      prev = cur
      if (!enc.stdin.write(bytes)) await drained(enc)
      // cancelled, or the encoder died, while it was catching up
      if (o.signal?.aborted) throw new Error('cancelled')
      if (enc.exitCode !== null || enc.signalCode !== null) break
      n++
      if (n % 3 === 0) o.onProgress?.(Math.min(0.97, n / total), `Segmenting subject · frame ${n}/${total}`)
    }
    enc.stdin.end()
    o.onProgress?.(0.98, 'Encoding cutout…')
    const code = await encDone
    if (o.signal?.aborted) throw new Error('cancelled')
    if (code !== 0) throw new Error(`Encoder failed: ${encErr.split('\n').filter(Boolean).slice(-4).join(' | ')}`)
    return { previewPath, mattePath, frames: n, model: recurrent ? 'RVM' : 'MODNet' }
  } finally {
    o.signal?.removeEventListener('abort', killEnc)
    if (enc.exitCode === null) enc.kill('SIGKILL')
  }
}

/** Waits until the encoder can take more, or has gone: a killed process never emits `drain`. */
function drained(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { child.stdin!.off('drain', done); child.off('close', done); resolve() }
    child.stdin!.once('drain', done)
    child.once('close', done)
  })
}
