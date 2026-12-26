// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { spawn, type ChildProcess } from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
import ffprobe from '@ffprobe-installer/ffprobe'
import { lowerPriority } from './system'

export const FFMPEG = (process.env.FFMPEG_PATH || (ffmpegPath as unknown as string)) as string
export const FFPROBE = (process.env.FFPROBE_PATH || ffprobe.path) as string

export interface ProbeResult {
  duration: number
  width: number
  height: number
  fps: number
  rotation: number
  hasVideo: boolean
  hasAudio: boolean
  videoCodec?: string
  audioCodec?: string
  format: string
  isImage: boolean
  /** the picture has transparency */
  alpha: boolean
}

export function run(cmd: string, args: string[], opts: { signal?: AbortSignal; onStderr?: (s: string) => void; input?: Buffer } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => { const s = String(d); stderr += s; if (stderr.length > 200_000) stderr = stderr.slice(-100_000); opts.onStderr?.(s) })
    child.on('error', reject)
    const onAbort = () => child.kill('SIGKILL')
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    child.on('close', (code) => { opts.signal?.removeEventListener('abort', onAbort); resolve({ code: code ?? -1, stdout, stderr }) })
    if (opts.input) child.stdin.end(opts.input); else child.stdin.end()
  })
}

/** FFmpeg's built-in VP8/VP9 decoders silently drop transparency; these input options keep it. */
export const alphaDecoder = (m: { meta?: Record<string, unknown> }): string[] =>
  m.meta?.alpha && (m.meta.videoCodec === 'vp9' || m.meta.videoCodec === 'vp8') ? ['-c:v', m.meta.videoCodec === 'vp9' ? 'libvpx-vp9' : 'libvpx'] : []

export async function probe(file: string): Promise<ProbeResult> {
  const r = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file])
  if (r.code !== 0) throw new Error(`Not a readable media file: ${r.stderr.split('\n').slice(0, 2).join(' ')}`)
  const j = JSON.parse(r.stdout) as { format?: { duration?: string; format_name?: string }; streams?: Record<string, any>[] }
  const v = j.streams?.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1) ?? j.streams?.find((s) => s.codec_type === 'video')
  const a = j.streams?.find((s) => s.codec_type === 'audio')
  const parseRate = (s?: string) => { if (!s) return 0; const [n, d] = s.split('/').map(Number); return d ? n / d : n }
  let rotation = 0
  const side = v?.side_data_list?.find((x: any) => x.rotation !== undefined)
  if (side) rotation = ((Number(side.rotation) % 360) + 360) % 360
  else if (v?.tags?.rotate) rotation = ((Number(v.tags.rotate) % 360) + 360) % 360
  let width = v?.width ?? 0, height = v?.height ?? 0
  if (rotation === 90 || rotation === 270) [width, height] = [height, width]
  const format = j.format?.format_name ?? ''
  const isImage = !!v && (['png_pipe', 'image2', 'jpeg_pipe', 'webp_pipe', 'gif'].some((f) => format.includes(f)) || (v.codec_name === 'mjpeg' && !a && !j.format?.duration)) && !a
  let duration = Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0)
  if (!isFinite(duration)) duration = 0
  return {
    duration: isImage ? 0 : duration, width, height,
    fps: parseRate(v?.avg_frame_rate) || parseRate(v?.r_frame_rate) || 0,
    alpha: /^(yuva|rgba|argb|bgra|abgr|gbrap|ya)/.test(v?.pix_fmt ?? '') || v?.tags?.alpha_mode === '1' || v?.tags?.ALPHA_MODE === '1',
    rotation, hasVideo: !!v, hasAudio: !!a, videoCodec: v?.codec_name, audioCodec: a?.codec_name, format, isImage,
  }
}

/** Run ffmpeg with `-progress pipe:1`; calls onProgress(seconds of output produced). */
export function runFfmpeg(args: string[], opts: { signal?: AbortSignal; cwd?: string; onProgress?: (outSeconds: number) => void; onStderr?: (s: string) => void } = {}): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child: ChildProcess = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args], { stdio: ['ignore', 'pipe', 'pipe'], cwd: opts.cwd })
    lowerPriority(child.pid)
    let stderr = '', buf = ''
    child.stdout!.on('data', (d) => {
      buf += String(d)
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/)
        if (m) opts.onProgress?.(Number(m[1]) / 1e6)
      }
    })
    child.stderr!.on('data', (d) => { const s = String(d); stderr += s; if (stderr.length > 200_000) stderr = stderr.slice(-100_000); opts.onStderr?.(s) })
    child.on('error', reject)
    const onAbort = () => child.kill('SIGKILL')
    if (opts.signal?.aborted) onAbort()
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    child.on('close', (code) => { opts.signal?.removeEventListener('abort', onAbort); resolve({ code: code ?? -1, stderr }) })
  })
}
