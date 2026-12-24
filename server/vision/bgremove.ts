/**
 * AI background removal.
 *
 * Model: MODNet (portrait matting, ONNX) — produces a soft alpha matte, which preserves hair detail
 * far better than a binary mask. Each frame is matted at reduced resolution, temporally smoothed
 * (motion-adaptive EMA) to suppress flicker, upscaled, and merged with the *original-resolution*
 * source by FFmpeg. Two artefacts are produced:
 *   • cutout.webm — VP9 + alpha (+ audio) for live preview
 *   • matte.mp4  — 8-bit grayscale matte used by the exporter (alphamerge) with the original media
 */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { FFMPEG } from '../ffmpeg'
import { getSession, ort } from './ort'
import { rgbFrames } from './frames'

export interface BgRemoveOptions {
  src: string; from: number; span: number; fps: number; srcW: number; srcH: number; hasAudio: boolean
  outDir: string; signal?: AbortSignal; onProgress?: (p: number, msg: string) => void
}

const MODEL = 'modnet.onnx'
const snap32 = (n: number) => Math.max(256, Math.round(n / 32) * 32)

export async function removeBackground(o: BgRemoveOptions): Promise<{ previewPath: string; mattePath: string; frames: number; model: string }> {
  const session = await getSession(MODEL)
  const aspect = o.srcW / o.srcH
  // keep the long side ≤ 768 for speed; MODNet is fully convolutional so any multiple of 32 works
  let mw: number, mh: number
  if (aspect >= 1) { mw = snap32(768); mh = snap32(768 / aspect) } else { mh = snap32(768); mw = snap32(768 * aspect) }
  const previewPath = resolve(o.outDir, 'cutout.webm'), mattePath = resolve(o.outDir, 'matte.mp4')
  const span = o.span
  const total = Math.max(1, Math.round(span * o.fps))

  // encoder: source (full-res) + matte (raw gray from stdin) → cutout.webm + matte.mp4
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-y',
    '-ss', String(o.from), '-t', String(span), '-i', o.src,
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${mw}x${mh}`, '-r', String(o.fps), '-i', 'pipe:0',
    '-filter_complex', `[0:v]fps=${o.fps},format=yuv420p[v];[1:v]scale=${o.srcW}:${o.srcH}:flags=bicubic,format=gray,split[m1][m2];[v][m1]alphamerge[fg]`,
    '-map', '[fg]', ...(o.hasAudio ? ['-map', '0:a:0', '-c:a', 'libopus', '-b:a', '96k'] : []),
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '26', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', previewPath,
    '-map', '[m2]', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '10', '-preset', 'veryfast', '-movflags', '+faststart', mattePath]
  const enc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] })
  let encErr = ''
  enc.stderr.on('data', (d) => (encErr += d))
  const encDone = new Promise<number>((r) => enc.on('close', (c) => r(c ?? -1)))
  enc.stdin.on('error', () => { /* handled by exit code */ })
  const killEnc = () => enc.kill('SIGKILL')
  o.signal?.addEventListener('abort', killEnc, { once: true })

  let prev: Float32Array | null = null
  let n = 0
  const plane = mw * mh
  const input = new Float32Array(3 * plane)
  try {
    for await (const frame of rgbFrames({ src: o.src, from: o.from, span, fps: o.fps, width: mw, height: mh, signal: o.signal })) {
      if (o.signal?.aborted) throw new Error('cancelled')
      // HWC uint8 → CHW float, (x − 127.5) / 127.5
      for (let i = 0; i < plane; i++) {
        input[i] = (frame[i * 3] - 127.5) / 127.5
        input[plane + i] = (frame[i * 3 + 1] - 127.5) / 127.5
        input[2 * plane + i] = (frame[i * 3 + 2] - 127.5) / 127.5
      }
      const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, mh, mw]) })
      const m = out[session.outputNames[0]].data as Float32Array
      // motion-adaptive temporal smoothing + gentle levels
      let diff = 0
      if (prev) { for (let i = 0; i < plane; i += 7) diff += Math.abs(m[i] - prev[i]); diff /= plane / 7 }
      const keep = prev ? Math.min(0.62, 0.62 * Math.exp(-diff * 14)) : 0
      const cur = new Float32Array(plane)
      const bytes = Buffer.allocUnsafe(plane)
      for (let i = 0; i < plane; i++) {
        let v = prev ? prev[i] * keep + m[i] * (1 - keep) : m[i]
        cur[i] = v
        v = (v - 0.03) / 0.94
        bytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0
      }
      prev = cur
      if (!enc.stdin.write(bytes)) await new Promise<void>((r) => enc.stdin.once('drain', () => r()))
      n++
      if (n % 3 === 0) o.onProgress?.(Math.min(0.97, n / total), `Segmenting subject · frame ${n}/${total}`)
    }
    enc.stdin.end()
    o.onProgress?.(0.98, 'Encoding cutout…')
    const code = await encDone
    if (o.signal?.aborted) throw new Error('cancelled')
    if (code !== 0) throw new Error(`Encoder failed: ${encErr.split('\n').filter(Boolean).slice(-4).join(' | ')}`)
    return { previewPath, mattePath, frames: n, model: 'MODNet' }
  } finally {
    o.signal?.removeEventListener('abort', killEnc)
    if (enc.exitCode === null) enc.kill('SIGKILL')
  }
}
