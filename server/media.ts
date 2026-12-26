// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { copyFileSync, mkdirSync, renameSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { nanoid } from 'nanoid'
import type { MediaAsset } from '../shared/types'
import { ALLOWED_EXT } from './config'
import { FFMPEG, alphaDecoder, probe, run, runFfmpeg } from './ffmpeg'
import { HttpError, extOf, media, mediaDir } from './store'

export const mediaUrl = (id: string, file: string) => `/files/media/${id}/${file}`

export async function ingestFile(tmpPath: string, originalName: string, mime: string, opts: { parentId?: string; kindOverride?: MediaAsset['kind']; meta?: Record<string, unknown> } = {}): Promise<MediaAsset> {
  const ext = extOf(originalName)
  const allowed = ALLOWED_EXT[ext]
  if (!allowed) throw new HttpError(415, `Unsupported file type "${ext || originalName}"`)
  const id = `med_${nanoid(9).replace(/[^A-Za-z0-9]/g, 'x')}`
  const dir = mediaDir(id)
  mkdirSync(dir, { recursive: true })
  const dest = resolve(dir, `original${ext}`)
  try { renameSync(tmpPath, dest) } catch { copyFileSync(tmpPath, dest) }
  const base: Omit<MediaAsset, 'kind'> = {
    id, name: originalName, mime, size: 0, duration: 0, width: 0, height: 0, fps: 0, hasAudio: false, hasVideo: false, rotation: 0,
    createdAt: new Date().toISOString(), folder: 'All media', url: mediaUrl(id, `original${ext}`), thumbUrl: null, proxyUrl: null, waveformUrl: null, parentId: opts.parentId, meta: opts.meta,
  }
  const { statSync } = await import('node:fs')
  base.size = statSync(dest).size

  if (allowed === 'lut') {
    const txt = readFileSync(dest, 'utf8').slice(0, 4000)
    if (!/LUT_3D_SIZE\s+\d+/i.test(txt)) { media.delete(id); throw new HttpError(422, 'Not a valid 3D .cube LUT (LUT_3D_SIZE missing)') }
    const m: MediaAsset = { ...base, kind: 'lut' }
    media.save(m)
    return m
  }

  let info
  try { info = await probe(dest) } catch (e) { media.delete(id); throw new HttpError(422, e instanceof Error ? e.message : 'Unreadable media') }
  if (!info.hasVideo && !info.hasAudio) { media.delete(id); throw new HttpError(422, 'File contains no audio or video') }
  // MediaRecorder / streamed WebM files carry no duration in the header → measure by decoding
  if (!info.isImage && !(info.duration > 0)) info.duration = await measureDuration(dest)
  const kind: MediaAsset['kind'] = opts.kindOverride ?? (allowed === 'image' || info.isImage ? 'image' : info.hasVideo ? 'video' : 'audio')
  const m: MediaAsset = {
    ...base, kind, duration: info.duration, width: info.width, height: info.height, fps: info.fps, rotation: info.rotation,
    hasAudio: info.hasAudio, hasVideo: info.hasVideo,
    meta: { ...opts.meta, alpha: info.alpha, videoCodec: info.videoCodec, audioCodec: info.audioCodec, proxyStatus: kind === 'video' ? 'pending' : 'none' },
  }
  media.save(m)

  // derived assets (best effort, never fail the upload)
  await makeThumb(m, dest).catch(() => {})
  if (m.hasAudio && kind !== 'matte') await makeWaveform(m, dest).catch(() => {})
  return media.get(id)!
}

async function makeThumb(m: MediaAsset, src: string) {
  if (m.kind === 'audio' || m.kind === 'lut') return
  const out = resolve(mediaDir(m.id), 'thumb.jpg')
  const at = m.kind === 'image' ? 0 : Math.min(m.duration * 0.1, 1.5)
  const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-ss', String(at), '-i', src, '-frames:v', '1', '-vf', 'scale=320:-2:force_original_aspect_ratio=decrease', '-q:v', '4', out])
  if (r.code === 0 && existsSync(out)) media.update(m.id, { thumbUrl: mediaUrl(m.id, 'thumb.jpg') })
}

async function makeWaveform(m: MediaAsset, src: string) {
  const out = resolve(mediaDir(m.id), 'wave.png')
  const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-i', src, '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=1600x120:colors=white', '-frames:v', '1', out])
  if (r.code === 0 && existsSync(out)) media.update(m.id, { waveformUrl: mediaUrl(m.id, 'wave.png') })
}

/** Build a browser-friendly, seek-friendly proxy. Called as a background job. */
export async function buildProxy(id: string, signal?: AbortSignal, onProgress?: (p: number) => void) {
  const m = media.get(id)
  if (!m || m.kind !== 'video') return
  const src = media.originalPath(m)
  // a transparent video needs a WebM preview: H.264 has no alpha and would turn the background black
  const alpha = !!m.meta?.alpha
  const file = alpha ? 'proxy.webm' : 'proxy.mp4'
  const out = resolve(mediaDir(id), file)
  media.update(id, { meta: { ...m.meta, proxyStatus: 'building' } })
  const maxH = 720
  const vf = `scale=-2:'min(${maxH},ih)':flags=bilinear,format=${alpha ? 'yuva420p' : 'yuv420p'}`
  const video = alpha
    ? ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '5', '-row-mt', '1', '-b:v', '0', '-crf', '32', '-auto-alt-ref', '0', '-g', '12']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25', '-g', '12', '-keyint_min', '12', '-sc_threshold', '0']
  const args = ['-y', ...alphaDecoder(m), '-i', src, '-map', '0:v:0', ...(m.hasAudio ? ['-map', '0:a:0'] : []), '-vf', vf, ...video,
    ...(m.hasAudio ? ['-c:a', alpha ? 'libopus' : 'aac', '-b:a', '128k'] : ['-an']), ...(alpha ? [] : ['-movflags', '+faststart']), out]
  const r = await runFfmpeg(args, { signal, onProgress: (s) => onProgress?.(Math.min(1, s / Math.max(0.1, m.duration))) })
  const cur = media.get(id)
  if (!cur) return
  if (r.code === 0) media.update(id, { proxyUrl: mediaUrl(id, file), meta: { ...cur.meta, proxyStatus: 'ready' } })
  else media.update(id, { meta: { ...cur.meta, proxyStatus: 'failed', proxyError: r.stderr.slice(-300) } })
}

/** Duration by decoding to null (for containers without a duration header, e.g. browser-recorded WebM). */
async function measureDuration(file: string): Promise<number> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostdin', '-i', file, '-f', 'null', '-'])
  const all = [...r.stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)]
  const last = all[all.length - 1]
  return last ? +last[1] * 3600 + +last[2] * 60 + parseFloat(last[3]) : 0
}
