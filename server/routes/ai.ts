import { Router } from 'express'
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import { ProjectSchema, type Cutout, type Project } from '../../shared/types'
import { clipEnd } from '../../shared/timeline'
import { DATA_DIR, LIMITS, ROOT, TMP_DIR, env } from '../config'
import { getJob, submitJob } from '../jobs'
import { ingestFile } from '../media'
import { HttpError, media as mediaStore, mediaDir, projects } from '../store'
import { PROVIDERS, transcribeProject } from '../ai/transcribe'
import { SYSTEM, projectContext, projectFrames, runAssistant } from '../ai/assistant'
import { agentLogin, agentLogo, agentStatus } from '../ai/agents'
import { ensureSfxLibrary } from '../sfx'
import { parseCommands } from '../../shared/commands'
import { applyEdits } from '../../shared/applyEdits'
import { geminiImage } from '../ai/gemini'
import { mattingAvailable, removeBackground } from '../vision/bgremove'
import { findCutout } from '../vision/cutcache'
import { detectFrames, trackMainSubject } from '../vision/detect'
import { detectFaces, faceModelAvailable } from '../vision/face'
import { autoEnhance, detectScenes, detectSilence } from '../vision/analysis'
import { matchLook } from '../vision/match'
import { modelAvailable } from '../vision/ort'
import { wrap, pid } from './core'

export const ai = Router()

// naive in-memory rate limiter for the expensive / paid endpoints
const hits = new Map<string, number[]>()
function limit(key: string, max: number, windowMs = 60_000) {
  const now = Date.now()
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (arr.length >= max) throw new HttpError(429, 'Too many requests — please wait a moment.')
  arr.push(now); hits.set(key, arr)
}

const Body = z.object({ project: ProjectSchema })
function getClip(project: Project, id: string) {
  const c = project.clips.find((x) => x.id === id)
  if (!c) throw new HttpError(404, 'Clip not found')
  return c
}
function videoSource(project: Project, clipId: string) {
  const c = getClip(project, clipId)
  if (c.type !== 'video' || !c.mediaId) throw new HttpError(400, 'Select a video clip')
  const m = mediaStore.get(c.mediaId)
  if (!m) throw new HttpError(404, 'Source media is missing')
  return { clip: c, media: m, src: mediaStore.originalPath(m), from: c.in, span: c.duration * c.speed }
}

ai.get('/providers', wrap((_req, res) => res.json(PROVIDERS.map((p) => ({ id: p.id, label: p.label, available: p.available(), note: p.note, timing: p.timing })))))

// ───────── captions ─────────
ai.post('/transcribe', wrap((req, res) => {
  limit(`tr:${req.ip}`, 10)
  const b = Body.extend({ clipIds: z.array(z.string()).optional(), language: z.enum(['auto', 'en', 'si', 'mixed']).default('auto'), provider: z.string().default('auto'), range: z.object({ start: z.number(), end: z.number() }).optional(), verbatim: z.boolean().optional() }).parse(req.body)
  const job = submitJob('transcribe', 'Generating captions', (ctx) => transcribeProject({ project: b.project, clipIds: b.clipIds, language: b.language, provider: b.provider, range: b.range, verbatim: b.verbatim, signal: ctx.signal, progress: ctx.progress }))
  res.status(202).json({ job })
}))

// ───────── background removal ─────────
/** cut-outs being made, so a reloaded page joins the running job instead of starting a second one */
const cutting: { mediaId: string; from: number; to: number; jobId: string }[] = []
ai.post('/remove-background', wrap((req, res) => {
  if (!mattingAvailable()) throw new HttpError(503, 'Segmentation model missing. Run `npm run setup`.')
  const b = Body.extend({ clipId: z.string(), range: z.object({ from: z.number().min(0), to: z.number() }).optional() }).parse(req.body)
  const source = videoSource(b.project, b.clipId)
  const { clip, media, src } = source
  const from = b.range?.from ?? source.from, span = b.range ? b.range.to - b.range.from : source.span
  if (span <= 0) throw new HttpError(400, 'Nothing to cut out')
  if (span > LIMITS.maxBackgroundRemovalSeconds) throw new HttpError(400, `Background removal is limited to ${LIMITS.maxBackgroundRemovalSeconds}s per clip. Split the clip first.`)
  const label = `Remove background · ${clip.name}`
  const saved = findCutout(media.id, from, from + span, modelAvailable('rvm.onnx') ? 'RVM' : 'MODNet')
  if (saved) return void res.status(202).json({ job: submitJob('bgremove', label, async () => saved) })
  const same = cutting.find((c) => c.mediaId === media.id && from >= c.from - 0.05 && from + span <= c.to + 0.05 && ['queued', 'running'].includes(getJob(c.jobId)?.status ?? ''))
  if (same) return void res.status(202).json({ job: getJob(same.jobId) })
  limit(`bg:${req.ip}`, 20) // only real work counts
  const fps = Math.min(30, Math.max(12, Math.round(media.fps || 30)))
  // the proxy (≤720p) is plenty for matting and decodes far faster than a 4K original
  const proxy = media.proxyUrl && !media.meta?.alpha ? resolve(mediaDir(media.id), 'proxy.mp4') : null
  const input = proxy && existsSync(proxy) ? { src: proxy, srcW: media.width, srcH: media.height } : { src, srcW: media.width, srcH: media.height }
  const job = submitJob('bgremove', label, async (ctx) => {
    const dir = resolve(TMP_DIR, `bg_${nanoid(6)}`)
    mkdirSync(dir, { recursive: true })
    try {
      const r = await removeBackground({ ...input, from, span, fps, hasAudio: media.hasAudio, outDir: dir, signal: ctx.signal, onProgress: ctx.progress })
      ctx.progress(0.99, 'Saving…')
      const preview = await ingestFile(r.previewPath, `${media.name} · cutout.webm`, 'video/webm', { parentId: media.id, meta: { cutout: true, proxyStatus: 'none' } })
      const matte = await ingestFile(r.mattePath, `${media.name} · matte.mp4`, 'video/mp4', { parentId: media.id, kindOverride: 'matte', meta: { proxyStatus: 'none' } })
      const cutout: Cutout = { previewMediaId: preview.id, matteMediaId: matte.id, from, to: from + span, model: r.model }
      const recorded = mediaStore.update(matte.id, { meta: { ...matte.meta, cutout } }) ?? matte
      return { cutout, media: [preview, recorded] }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  cutting.push({ mediaId: media.id, from, to: from + span, jobId: job.id })
  res.status(202).json({ job })
}))

// ───────── detection / reframing / scenes ─────────
ai.post('/detect', wrap((req, res) => {
  const b = Body.extend({ clipId: z.string() }).parse(req.body)
  const { clip, media, src, from, span } = videoSource(b.project, b.clipId)
  const job = submitJob('detect', `Detect subjects · ${clip.name}`, async (ctx) => {
    const frames = await detectFrames({ src, from, span: Math.min(span, 120), sampleFps: 2, srcW: media.width, srcH: media.height, signal: ctx.signal, onProgress: (p) => ctx.progress(p, 'Detecting objects…') })
    // summarise by label
    const tally: Record<string, { count: number; best: number; category: string }> = {}
    for (const f of frames) for (const bx of f.boxes) { const t = (tally[bx.label] ??= { count: 0, best: 0, category: bx.category }); t.count++; t.best = Math.max(t.best, bx.score) }
    const track = trackMainSubject(frames, { span })
    const scenes = await detectScenes(src, from, span, 0.32, ctx.signal).catch(() => [] as number[])
    return {
      objects: Object.entries(tally).map(([label, v]) => ({ label, category: v.category, frames: v.count, confidence: +v.best.toFixed(2) })).sort((a, b) => b.frames - a.frames),
      frames: frames.map((f) => ({ t: f.t, boxes: f.boxes })),
      subject: { kind: track.subject, coverage: +track.coverage.toFixed(2), outOfFrame: track.outOfFrame.map((r) => ({ start: clip.start + r.start / clip.speed, end: clip.start + r.end / clip.speed })) },
      scenes: scenes.map((t) => clip.start + t / clip.speed),
    }
  })
  res.status(202).json({ job })
}))

ai.post('/reframe', wrap((req, res) => {
  const b = Body.extend({ clipId: z.string(), zoom: z.number().min(1).max(3).optional(), subject: z.enum(['auto', 'face', 'person']).default('auto'), smooth: z.enum(['calm', 'normal', 'snappy']).default('normal') }).parse(req.body)
  const { clip, media, src, from, span } = videoSource(b.project, b.clipId)
  if (b.subject === 'face' && !faceModelAvailable()) throw new HttpError(503, 'Face model missing. Run `npm run setup`.')
  const zoom = b.zoom ?? 1
  const job = submitJob('reframe', `Auto-reframe · ${clip.name}`, async (ctx) => {
    const common = { src, from, span, sampleFps: 4, srcW: media.width, srcH: media.height, signal: ctx.signal }
    let frames: Awaited<ReturnType<typeof detectFaces>> = []
    let used: 'face' | 'person' = 'face'
    // faces are the best thing to follow; fall back to the whole person when no face is found (back turned, too small, …)
    if (b.subject !== 'person' && faceModelAvailable()) {
      frames = await detectFaces({ ...common, onProgress: (p) => ctx.progress(p * (b.subject === 'face' ? 0.95 : 0.6), 'Following the face…') })
      const cov = frames.filter((f) => f.boxes.length).length / Math.max(1, frames.length)
      if (cov < 0.2 && b.subject === 'auto') frames = []
    }
    if (!frames.length) {
      used = 'person'
      frames = await detectFrames({ ...common, onProgress: (p) => ctx.progress(0.5 + p * 0.45, 'Tracking subject…') })
    }
    const track = trackMainSubject(frames, { span, smooth: b.smooth })
    if (track.coverage < 0.15) throw new Error('No clear subject was found in this clip, so there is nothing to track. Try a clip with a visible person.')
    // keep the face in the upper part of the picture when the crop window is shorter than the source (extra zoom, portrait → square …)
    const { width: PW, height: PH } = b.project.settings
    const kCover = Math.max(PW / media.width, PH / media.height)
    const windowFrac = Math.min(1, PH / (media.height * kCover * zoom))
    const lift = track.subject === 'face' ? 0.1 * windowFrac : 0
    const keys = track.keyframes.map((k) => ({ t: +k.t.toFixed(3), cx: +k.cx.toFixed(4), cy: +Math.min(1, k.cy + lift).toFixed(4) }))
    return { reframe: { keyframes: keys, zoom }, coverage: track.coverage, subject: track.subject, tracked: used, outOfFrame: track.outOfFrame }
  })
  res.status(202).json({ job })
}))

ai.post('/scenes', wrap((req, res) => {
  const b = Body.extend({ clipId: z.string(), threshold: z.number().min(0.1).max(0.9).optional() }).parse(req.body)
  const { clip, src, from, span } = videoSource(b.project, b.clipId)
  const job = submitJob('scenes', `Detect scene changes · ${clip.name}`, async (ctx) => {
    const t = await detectScenes(src, from, span, b.threshold ?? 0.32, ctx.signal)
    return { times: t.map((x) => clip.start + x / clip.speed) }
  })
  res.status(202).json({ job })
}))

// ───────── enhance / silence ─────────
ai.post('/enhance', wrap((req, res) => {
  const b = Body.extend({ clipId: z.string() }).parse(req.body)
  const c = getClip(b.project, b.clipId)
  if (!c.mediaId) throw new HttpError(400, 'Select a video or image clip')
  const m = mediaStore.get(c.mediaId)
  if (!m) throw new HttpError(404, 'Source media missing')
  const job = submitJob('enhance', `Auto enhance · ${c.name}`, async (ctx) => {
    ctx.progress(0.1, 'Sampling frames…')
    const r = await autoEnhance(mediaStore.originalPath(m), m.kind === 'image' ? 0 : c.in, m.kind === 'image' ? 1 : Math.max(0.5, c.duration * c.speed), ctx.signal)
    return r
  })
  res.status(202).json({ job })
}))

ai.post('/match-look', wrap((req, res) => {
  const b = Body.extend({ clipId: z.string(), referenceMediaId: z.string(), strength: z.number().min(0).max(1).default(0.8) }).parse(req.body)
  const c = getClip(b.project, b.clipId)
  if (!c.mediaId) throw new HttpError(400, 'Select a video or image clip')
  const m = mediaStore.get(c.mediaId), ref = mediaStore.get(b.referenceMediaId)
  if (!m) throw new HttpError(404, 'Source media missing')
  if (!ref || (ref.kind !== 'image' && ref.kind !== 'video')) throw new HttpError(400, 'Pick an image or video as the reference')
  const job = submitJob('match-look', `Match look · ${c.name}`, async (ctx) => {
    ctx.progress(0.1, 'Comparing colour with the reference…')
    return matchLook({
      clip: { src: mediaStore.originalPath(m), from: m.kind === 'image' ? 0 : c.in, span: m.kind === 'image' ? 1 : Math.max(0.5, c.duration * c.speed), isImage: m.kind === 'image' },
      ref: { src: mediaStore.originalPath(ref), at: ref.kind === 'image' ? 0 : Math.min(1, ref.duration / 2) },
      strength: b.strength, signal: ctx.signal,
    })
  })
  res.status(202).json({ job })
}))

ai.post('/silence', wrap((req, res) => {
  const b = Body.extend({ clipIds: z.array(z.string()).optional(), minSilence: z.number().min(0.2).max(5).default(0.6), thresholdDb: z.number().min(-70).max(-10).default(-35), pad: z.number().min(0).max(0.5).default(0.12) }).parse(req.body)
  const clips = b.project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && c.mediaId && (b.clipIds?.length ? b.clipIds.includes(c.id) : c.audio.role !== 'music'))
  if (!clips.length) throw new HttpError(400, 'No clips with speech to analyse')
  const job = submitJob('silence', 'Detect silence', async (ctx) => {
    const ranges: { start: number; end: number }[] = []
    let i = 0
    for (const c of clips) {
      const m = mediaStore.get(c.mediaId!)
      if (!m?.hasAudio) continue
      ctx.progress(i++ / clips.length, `Analysing ${c.name}`)
      const sil = await detectSilence(mediaStore.originalPath(m), c.in, c.duration * c.speed, b.minSilence, b.thresholdDb, ctx.signal)
      const pad = b.pad // keep a breath of room around speech
      for (const s of sil) {
        const a = c.start + (s.start + pad) / c.speed, z = c.start + (s.end - pad) / c.speed
        if (z - a > 0.15) ranges.push({ start: Math.max(c.start, a), end: Math.min(clipEnd(c), z) })
      }
    }
    // only cut where *every* analysed clip covering that instant is silent
    const merged = ranges.sort((a, z) => a.start - z.start).reduce<{ start: number; end: number }[]>((acc, r) => { const l = acc[acc.length - 1]; if (l && r.start <= l.end) l.end = Math.max(l.end, r.end); else acc.push({ ...r }); return acc }, [])
    const total = merged.reduce((s, r) => s + r.end - r.start, 0)
    return { ranges: merged, totalSeconds: +total.toFixed(2), count: merged.length }
  })
  res.status(202).json({ job })
}))

// ───────── AI background image ─────────
ai.post('/background-image', wrap((req, res) => {
  limit(`img:${req.ip}`, 8)
  const b = z.object({ prompt: z.string().min(3).max(500), width: z.number().int().min(64).max(7680), height: z.number().int().min(64).max(4320) }).parse(req.body)
  if (!env.geminiKey()) throw new HttpError(503, 'Image generation needs GEMINI_API_KEY (or another provider) configured on the server.')
  const orientation = b.height > b.width * 1.2 ? 'vertical portrait 9:16' : b.width > b.height * 1.2 ? 'horizontal landscape 16:9' : 'square'
  const job = submitJob('bg-image', 'Generating background', async (ctx) => {
    ctx.progress(0.1, 'Asking the image model…')
    const img = await geminiImage(`Create a ${orientation} background plate for a video. Scene: ${b.prompt}. Photographic, high quality, softly lit, shallow depth of field, EMPTY of people, faces, text, logos and watermarks, with clear space in the centre for a person standing in front of it.`, ctx.signal)
    const file = resolve(TMP_DIR, `gen_${nanoid(6)}.${img.mime.includes('jpeg') ? 'jpg' : 'png'}`)
    writeFileSync(file, img.data)
    const m = await ingestFile(file, `AI background · ${b.prompt.slice(0, 40)}.${img.mime.includes('jpeg') ? 'jpg' : 'png'}`, img.mime, { meta: { generated: true, prompt: b.prompt } })
    return { media: m }
  })
  res.status(202).json({ job })
}))

// ───────── assistant ─────────
ai.post('/assistant', wrap(async (req, res) => {
  limit(`as:${req.ip}`, 20)
  const b = Body.extend({ message: z.string().min(1).max(2000), selection: z.array(z.string()).default([]), playhead: z.number().default(0), history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(2000) })).max(20).default([]), provider: z.enum(['gemini', 'claude', 'codex']).default('gemini') }).parse(req.body)
  // stop the model if the browser goes away
  const gone = new AbortController()
  res.on('close', () => { if (!res.writableEnded) gone.abort() })
  res.json(await runAssistant(b, gone.signal))
}))

// ───────── Claude / ChatGPT sign-in ─────────
const AgentParam = z.enum(['claude', 'codex'])
ai.get('/agents', wrap(async (_req, res) => res.json(await Promise.all(AgentParam.options.map(agentStatus)))))
ai.get('/agents/:id/logo', wrap((req, res) => {
  const file = agentLogo(AgentParam.parse(req.params.id))
  if (!file) throw new HttpError(404, 'No logo on this computer')
  res.sendFile(file, { dotfiles: 'allow', maxAge: '1h' }) // the path is inside a dot folder (~/.vscode)
}))
ai.post('/agents/:id/login', wrap(async (req, res) => {
  // a JSON request cannot be sent here by another web site without this server's permission
  if (!req.is('application/json')) throw new HttpError(415, 'Send JSON')
  res.json(await agentLogin(AgentParam.parse(req.params.id)))
}))

// ───────── outside apps (MCP) ─────────
/** What to paste into each app so it can start server/mcp.ts. */
ai.get('/mcp-config', wrap((_req, res) => {
  // prefer the `node` on PATH that points at this one: it survives upgrades (Homebrew moves the real folder each time)
  const node = (process.env.PATH ?? '').split(delimiter).map((d) => join(d, process.platform === 'win32' ? 'node.exe' : 'node'))
    .find((f) => { try { return realpathSync(f) === process.execPath } catch { return false } }) ?? process.execPath
  const args = [resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'), resolve(ROOT, 'server', 'mcp.ts')]
  let vars: Record<string, string> = process.env.PORT ? { PORT: process.env.PORT } : {}
  let command = node
  const exe = process.env.VIRELLO_DESKTOP_EXE
  if (exe) {
    command = exe
    args.splice(0, args.length, resolve(ROOT, 'dist-server', 'mcp.mjs'))
    vars = { ...vars, ELECTRON_RUN_AS_NODE: '1', VIRELLO_DATA_DIR: DATA_DIR }
  }
  const flags = exe ? Object.entries(vars).map(([k, v]) => `--env ${k}="${v}" `).join('') : ''
  const shell = [command, ...args].map((a) => `"${a}"`).join(' ')
  res.json({
    claudeDesktop: JSON.stringify({ mcpServers: { 'virello-studio': { command, args, ...(Object.keys(vars).length ? { env: vars } : {}) } } }, null, 2),
    claudeDesktopFile: process.platform === 'win32' ? '%APPDATA%\\Claude\\claude_desktop_config.json' : '~/Library/Application Support/Claude/claude_desktop_config.json',
    claudeCode: `claude mcp add virello-studio ${flags}-- ${shell}`,
    codex: `codex mcp add virello-studio ${flags}-- ${shell}`,
  })
}))

function saved(id: string) {
  const p = projects.get(id)
  if (!p) throw new HttpError(404, 'Project not found')
  return p
}
ai.get('/guide', wrap((_req, res) => res.json({ guide: `${SYSTEM}\n\nFrom an outside app: send the commands with apply_edits (no {"message"} wrapper). Job actions cannot be run from outside; ask the user to run them in Virello Studio.` })))
ai.get('/projects/:id/context', wrap(async (req, res) => res.json((await projectContext(saved(pid(req)))).state)))
ai.get('/projects/:id/frames', wrap(async (req, res) => {
  const p = saved(pid(req))
  const { media } = await projectContext(p)
  res.json((await projectFrames(p, media)).parts.map((f) => ({ mimeType: f.mimeType, data: f.data.toString('base64') })))
}))
ai.post('/projects/:id/commands', wrap(async (req, res) => {
  const { commands: raw } = z.object({ commands: z.array(z.unknown()).min(1).max(40) }).parse(req.body)
  const { commands, errors } = parseCommands(raw)
  await ensureSfxLibrary().catch(() => []) // sound-effect commands need the built-in sounds
  const all = Object.fromEntries(mediaStore.list().map((m) => [m.id, m]))
  // read again and save without waiting in between, so an autosave cannot slip in and be overwritten
  const out = applyEdits(saved(pid(req)), commands, all)
  if (out.applied) projects.save(out.project) // no base revision: the version being replaced is always kept
  res.json({ applied: out.applied, errors: [...errors, ...out.errors], needsTheEditor: out.needsEditor })
}))
