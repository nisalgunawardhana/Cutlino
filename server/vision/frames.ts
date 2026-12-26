// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { spawn } from 'node:child_process'
import { FFMPEG } from '../ffmpeg'

/** Decode a source range into raw RGB frames of a fixed size, yielding one Buffer per frame. */
export async function* rgbFrames(opts: { src: string; from: number; span: number; fps: number; width: number; height: number; fit?: 'stretch' | 'letterbox'; signal?: AbortSignal }): AsyncGenerator<Buffer> {
  const { src, from, span, fps, width, height } = opts
  const vf = opts.fit === 'letterbox'
    ? `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=area,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x727272`
    : `fps=${fps},scale=${width}:${height}:flags=area`
  const child = spawn(FFMPEG, ['-hide_banner', '-v', 'error', '-nostdin', '-ss', String(from), '-t', String(span), '-i', src, '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] })
  const abort = () => child.kill('SIGKILL')
  opts.signal?.addEventListener('abort', abort, { once: true })
  const size = width * height * 3
  let buf: Buffer = Buffer.alloc(0)
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d))
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
      while (buf.length >= size) { yield Buffer.from(buf.subarray(0, size)); buf = buf.subarray(size) }
    }
    const code: number = await new Promise((r) => (child.exitCode !== null ? r(child.exitCode) : child.on('close', (c) => r(c ?? 0))))
    if (code !== 0 && !opts.signal?.aborted) throw new Error(`Frame decode failed: ${stderr.slice(-300)}`)
  } finally {
    opts.signal?.removeEventListener('abort', abort)
    if (child.exitCode === null) child.kill('SIGKILL')
  }
}
