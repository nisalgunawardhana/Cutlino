// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Editing helpers that need FFmpeg or the vision models: stills, reverse, filmstrips, tracking and scope frames. */
import { Router } from 'express'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import { ExportOptionsSchema, ProjectSchema, type MediaAsset } from '../../shared/types'
import { projectDuration } from '../../shared/timeline'
import { FONTS_DIR, TMP_DIR } from '../config'
import { FFMPEG, run, runFfmpeg } from '../ffmpeg'
import { submitJob } from '../jobs'
import { buildProxy, ingestFile, mediaUrl } from '../media'
import { planRender } from '../render/build'
import { HttpError, media, mediaDir } from '../store'
import { detectFaces, faceModelAvailable } from '../vision/face'
import { detectFrames, trackMainSubject } from '../vision/detect'
import { threads } from '../system'
import { wrap, pid } from './core'

export const tools = Router()

const videoOf = (id: string): MediaAsset => {
  const m = media.get(id)
  if (!m || m.kind !== 'video') throw new HttpError(404, 'Video not found')
  return m
}
const workDir = (prefix: string) => { const d = resolve(TMP_DIR, `${prefix}_${nanoid(8).replace(/[^A-Za-z0-9]/g, 'x')}`); mkdirSync(d, { recursive: true }); return d }

/** The picture at one moment of a video, saved as a new image (used by freeze frame). */
tools.post('/media/:id/frame', wrap(async (req, res) => {
  const { t } = z.object({ t: z.number().min(0) }).parse(req.body)
  const m = videoOf(pid(req))
  const dir = workDir('still')
  try {
    const out = resolve(dir, 'frame.png')
    const r = await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(Math.max(0, Math.min(t, m.duration - 0.05))), '-i', media.originalPath(m), '-frames:v', '1', out])
    if (r.code !== 0 || !existsSync(out)) throw new HttpError(500, 'Could not read that frame')
    res.status(201).json(await ingestFile(out, `${m.name} · frame.png`, 'image/png', { parentId: m.id }))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}))

/**
 * Reversed copy of a stretch of video. FFmpeg's reverse keeps every frame in memory, so the stretch is reversed one
 * second at a time (last second first) and the pieces are joined, which keeps memory flat for any length.
 */
tools.post('/media/:id/reverse', wrap((req, res) => {
  const { from, to } = z.object({ from: z.number().min(0), to: z.number().min(0) }).parse(req.body)
  const m = videoOf(pid(req))
  const end = Math.min(to, m.duration)
  if (end - from < 0.1) throw new HttpError(400, 'The stretch is too short to reverse')
  if (end - from > 120) throw new HttpError(400, 'Reverse works on up to 2 minutes at a time — split the clip first')
  const job = submitJob('reverse', `Reverse · ${m.name}`, async (ctx) => {
    const dir = workDir('rev')
    try {
      const src = media.originalPath(m)
      const parts: string[] = []
      const count = Math.ceil(end - from)
      for (let i = 0; i < count; i++) {
        const b = end - i, a = Math.max(from, b - 1)
        if (b - a < 0.02) break
        const part = `p${i}.mov`
        const r = await runFfmpeg(['-y', '-ss', String(a), '-t', String(b - a), '-i', src, '-vf', 'reverse', ...(m.hasAudio ? ['-af', 'areverse'] : []),
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-threads', String(threads()), '-pix_fmt', 'yuv420p', ...(m.hasAudio ? ['-c:a', 'pcm_s16le'] : ['-an']), resolve(dir, part)], { signal: ctx.signal })
        if (r.code !== 0) throw new Error(`Reverse failed: ${r.stderr.split('\n').filter(Boolean).slice(-3).join(' | ')}`)
        parts.push(part)
        ctx.progress(((i + 1) / count) * 0.9, 'Reversing…')
      }
      writeFileSync(resolve(dir, 'list.txt'), parts.map((p) => `file '${p}'`).join('\n'))
      const out = resolve(dir, 'reversed.mp4')
      const r = await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', resolve(dir, 'list.txt'), '-c:v', 'copy', ...(m.hasAudio ? ['-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart', out], { signal: ctx.signal })
      if (r.code !== 0) throw new Error('Reverse failed while joining the pieces')
      const asset = await ingestFile(out, `${m.name} · reversed.mp4`, 'video/mp4', { parentId: m.id })
      submitJob('proxy', `Preview proxy: ${asset.name}`, (c) => buildProxy(asset.id, c.signal, (p) => c.progress(p)))
      return { media: asset }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  res.status(202).json({ job })
}))

// ───────── filmstrip ─────────
const STRIP_TILES = 40
const strips = new Map<string, Promise<unknown>>()
let stripQueue: Promise<unknown> = Promise.resolve()
tools.get('/media/:id/filmstrip', wrap(async (req, res) => {
  const m = videoOf(pid(req))
  const file = resolve(mediaDir(m.id), 'strip.jpg')
  const w = Math.max(2, Math.round((48 * (m.width || 16)) / (m.height || 9) / 2) * 2)
  if (!existsSync(file)) {
    let job = strips.get(m.id)
    if (!job) {
      // one at a time: a library full of videos must not start a dozen decoders together
      job = stripQueue = stripQueue.catch(() => {}).then(async () => {
        const src = m.proxyUrl ? resolve(mediaDir(m.id), m.proxyUrl.split('/').pop()!) : media.originalPath(m)
        const r = await run(FFMPEG, ['-y', '-v', 'error', '-i', src, '-an', '-vf', `fps=${STRIP_TILES}/${Math.max(0.5, m.duration)},scale=${w}:48,tile=${STRIP_TILES}x1`, '-frames:v', '1', '-q:v', '6', file])
        if (r.code !== 0) throw new HttpError(500, 'Could not build thumbnails')
      })
      strips.set(m.id, job)
      job.finally(() => strips.delete(m.id)).catch(() => {})
    }
    await job
  }
  res.json({ url: mediaUrl(m.id, 'strip.jpg'), tiles: STRIP_TILES, tileWidth: w, tileHeight: 48 })
}))

// ───────── waveform ─────────
const PEAKS_PER_SEC = 50
let peaksQueue: Promise<unknown> = Promise.resolve()
/** Loudness over time, one byte per slice, so the timeline can draw a sharp waveform at any zoom. */
tools.get('/media/:id/peaks', wrap(async (req, res) => {
  const m = media.get(pid(req))
  if (!m || !m.hasAudio) throw new HttpError(404, 'No audio found')
  const file = resolve(mediaDir(m.id), 'peaks.bin')
  if (!existsSync(file)) {
    const job = (peaksQueue = peaksQueue.catch(() => {}).then(async () => {
      if (existsSync(file)) return
      const dir = workDir('peaks')
      try {
        const raw = resolve(dir, 'audio.raw')
        const r = await run(FFMPEG, ['-y', '-v', 'error', '-i', media.originalPath(m), '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', raw])
        if (r.code !== 0) throw new HttpError(500, 'Could not read the audio')
        writeFileSync(file, peaksOf(readFileSync(raw), 8000 / PEAKS_PER_SEC))
      } finally { rmSync(dir, { recursive: true, force: true }) }
    }))
    await job
  }
  res.json({ perSec: PEAKS_PER_SEC, data: readFileSync(file).toString('base64') })
}))

/** Loudest sample of each slice of 16-bit mono audio, scaled so the loudest moment of the file is 255. */
function peaksOf(pcm: Buffer, size: number): Buffer {
  const samples = Math.floor(pcm.length / 2)
  const peaks = new Array<number>(Math.ceil(samples / size)).fill(0)
  let top = 1
  for (let i = 0; i < samples; i++) {
    const v = Math.abs(pcm.readInt16LE(i * 2)), k = Math.floor(i / size)
    if (v > peaks[k]) { peaks[k] = v; if (v > top) top = v }
  }
  // a nearly silent file is not blown up into what looks like speech
  const scale = 255 / Math.max(top, 3000)
  return Buffer.from(peaks.map((v) => Math.round(v * scale)))
}

/** Where the main face (or person) is over a stretch of video, as fractions of the source picture. */
tools.post('/media/:id/track', wrap((req, res) => {
  const { from, to } = z.object({ from: z.number().min(0), to: z.number().min(0) }).parse(req.body)
  const m = videoOf(pid(req))
  const span = Math.min(to, m.duration) - from
  if (span < 0.1) throw new HttpError(400, 'The stretch is too short')
  if (span > 600) throw new HttpError(400, 'Track up to 10 minutes at a time')
  const job = submitJob('track', `Track face · ${m.name}`, async (ctx) => {
    const common = { src: media.originalPath(m), from, span, sampleFps: Math.min(4, 79 / span), srcW: m.width, srcH: m.height, signal: ctx.signal, onProgress: (p: number) => ctx.progress(p * 0.95, 'Tracking…') }
    let frames = faceModelAvailable() ? await detectFaces(common) : []
    if (frames.filter((f) => f.boxes.length).length < frames.length * 0.2) frames = await detectFrames(common)
    const track = trackMainSubject(frames, { span, smooth: 'snappy' })
    if (track.coverage < 0.15) throw new Error('No face or person was found in this stretch')
    const boxes = frames.flatMap((f) => (f.boxes.length ? [f.boxes.reduce((a, b) => (a.w * a.h > b.w * b.h ? a : b))] : []))
    const mid = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]
    return { keys: track.keyframes.map((k) => ({ t: +k.t.toFixed(3), cx: k.cx, cy: k.cy })), w: mid(boxes.map((b) => b.w)), h: mid(boxes.map((b) => b.h)) }
  })
  res.status(202).json({ job })
}))

/** The exact exported picture at one moment, small, for the scopes. */
tools.post('/scope-frame', wrap(async (req, res) => {
  const b = z.object({ project: ProjectSchema, t: z.number().min(0) }).parse(req.body)
  const { width, height, fps } = b.project.settings
  const k = 320 / Math.max(width, height)
  const opts = ExportOptionsSchema.parse({ preset: 'scope', width: Math.max(64, Math.round((width * k) / 2) * 2), height: Math.max(64, Math.round((height * k) / 2) * 2), fps, codec: 'h264', container: 'mp4', videoBitrate: 0, crf: 20, audioBitrate: 128, burnCaptions: false, range: null })
  const from = Math.floor(Math.max(0, Math.min(b.t, projectDuration(b.project) - 1 / fps)) * fps) / fps
  const dir = workDir('scope')
  try {
    try { symlinkSync(FONTS_DIR, resolve(dir, 'fonts'), process.platform === 'win32' ? 'junction' : 'dir') } catch { /* exists */ }
    const plan = planRender(b.project, opts, dir, (id) => media.get(id), undefined, { videoOnly: true, still: true, window: { from, to: from + 1 / fps } })
    writeFileSync(resolve(dir, 'filters.txt'), plan.filterGraph)
    if (plan.assText) writeFileSync(resolve(dir, 'subs.ass'), plan.assText)
    const r = await runFfmpeg([...plan.args, 'frame.png'], { cwd: dir })
    if (r.code !== 0) throw new HttpError(500, 'Could not render that frame')
    res.sendFile(resolve(dir, 'frame.png'), () => rmSync(dir, { recursive: true, force: true }))
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e }
}))
