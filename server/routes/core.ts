import { Router, type Request, type Response, type NextFunction } from 'express'
import multer from 'multer'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { ZodError } from 'zod'
import { FONTS_DIR, LIMITS, TMP_DIR, env } from '../config'
import { cancelJob, getJob, listJobs, queuePosition, submitJob } from '../jobs'
import { buildProxy, ingestFile } from '../media'
import { ensureSfxLibrary } from '../sfx'
import { startExport } from '../render/export'
import { hardwareEncoder } from '../render/encoders'
import { HttpError, exportDir, exportsStore, media, projects, templates, versions } from '../store'
import { TemplateSchema } from '../../shared/templates'
import { emptyProject, ProjectSchema, ProjectSettingsSchema, uid, type Project } from '../../shared/types'
import { z } from 'zod'
import { FONT_FAMILIES } from '../../shared/presets'
import { existsSync } from 'node:fs'
import { MODELS_DIR } from '../config'

export const wrap = (fn: (req: Request, res: Response) => Promise<unknown> | unknown) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res)).catch(next)

export const pid = (req: Request) => String(req.params.id)
export const core = Router()

core.get('/health', wrap(async (_req, res) => {
  res.json({
    ok: true,
    features: {
      gemini: !!env.geminiKey(),
      openaiWhisper: !!env.openaiKey(),
      whisperCpp: !!(env.whisperCppBin() && env.whisperCppModel()),
      segmentationModel: ['rvm.onnx', 'modnet.onnx'].some((f) => existsSync(resolve(MODELS_DIR, f))),
      detectionModel: existsSync(resolve(MODELS_DIR, 'yolov10n.onnx')),
      hardwareEncoder: await hardwareEncoder('h264'),
      faceModel: existsSync(resolve(MODELS_DIR, 'yunet.onnx')),
      rnnoiseModel: existsSync(resolve(MODELS_DIR, 'rnnoise.rnnn')),
      fonts: FONT_FAMILIES.map((f) => ({ family: f.family, present: existsSync(resolve(FONTS_DIR, f.file)) })),
    },
    limits: LIMITS,
  })
}))

// ───────── projects ─────────
core.get('/projects', wrap((_req, res) => res.json(projects.list())))
core.post('/projects', wrap((req, res) => {
  const body = z.object({ name: z.string().min(1).max(120), settings: ProjectSettingsSchema.partial().optional() }).parse(req.body)
  res.status(201).json(projects.save(emptyProject(body.name, body.settings)))
}))
core.get('/projects/:id', wrap((req, res) => {
  const p = projects.get(pid(req))
  if (!p) throw new HttpError(404, 'Project not found')
  // attach media records so the client can render without N requests
  const mediaMap = Object.fromEntries(p.mediaIds.map((id) => [id, media.get(id)]).filter(([, m]) => m))
  const extra = new Set<string>()
  for (const c of p.clips) {
    if (c.mediaId) extra.add(c.mediaId)
    for (const k of [c.cutout, c.subject]) if (k) { extra.add(k.previewMediaId); extra.add(k.matteMediaId) }
    if (c.grade.lut) extra.add(c.grade.lut.mediaId)
  }
  for (const id of extra) { const m = media.get(id); if (m) mediaMap[id] = m }
  res.json({ project: p, media: mediaMap })
}))
core.put('/projects/:id', wrap((req, res) => {
  const p = ProjectSchema.parse(req.body)
  if (p.id !== pid(req)) throw new HttpError(400, 'Project id mismatch')
  const saved = projects.save(p, req.get('x-base-revision'))
  res.json({ updatedAt: saved.updatedAt })
}))
core.get('/projects/:id/versions', wrap((req, res) => res.json(versions.list(pid(req)))))
core.get('/projects/:id/versions/:v', wrap((req, res) => {
  const p = versions.get(pid(req), String(req.params.v))
  if (!p) throw new HttpError(404, 'Version not found')
  res.json(p)
}))
core.post('/projects/:id/duplicate', wrap((req, res) => {
  const p = projects.get(pid(req))
  if (!p) throw new HttpError(404, 'Project not found')
  const copy: Project = { ...structuredClone(p), id: uid('prj'), name: `${p.name} copy`, createdAt: new Date().toISOString() }
  res.status(201).json(projects.save(copy))
}))
core.delete('/projects/:id', wrap((req, res) => { projects.delete(pid(req)); res.json({ ok: true }) }))

// ───────── media ─────────
const upload = multer({ dest: TMP_DIR, limits: { fileSize: LIMITS.maxUploadBytes, files: 20 } })
core.get('/media', wrap((_req, res) => res.json(media.list().filter((m) => m.kind !== 'matte'))))
core.post('/media', upload.array('file', 20), wrap(async (req, res) => {
  const files = (req.files as Express.Multer.File[]) ?? []
  if (!files.length) throw new HttpError(400, 'No file uploaded')
  const out = [] as unknown[]
  const errors: { name: string; error: string }[] = []
  for (const f of files) {
    try {
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8')
      const asset = await ingestFile(f.path, name, f.mimetype)
      out.push(asset)
      if (asset.kind === 'video') submitJob('proxy', `Preview proxy: ${asset.name}`, (ctx) => buildProxy(asset.id, ctx.signal, (p) => ctx.progress(p)))
    } catch (e) {
      rmSync(f.path, { force: true })
      errors.push({ name: f.originalname, error: e instanceof Error ? e.message : String(e) })
    }
  }
  res.status(out.length ? 201 : 422).json({ media: out, errors })
}))
core.patch('/media/:id', wrap((req, res) => {
  const body = z.object({ name: z.string().min(1).max(200).optional(), folder: z.string().min(1).max(80).optional() }).parse(req.body)
  const m = media.update(pid(req), body)
  if (!m) throw new HttpError(404, 'Not found')
  res.json(m)
}))
core.delete('/media/:id', wrap((req, res) => {
  for (const f of projects.list()) { const p = projects.get(f.id); if (p?.clips.some((c) => [c.mediaId, c.grade.lut?.mediaId, c.cutout?.previewMediaId, c.cutout?.matteMediaId, c.subject?.previewMediaId, c.subject?.matteMediaId].includes(pid(req)))) throw new HttpError(409, `Media is used by project “${p.name}”`) }
  media.delete(pid(req)); res.json({ ok: true })
}))
core.post('/sfx/ensure', wrap(async (_req, res) => res.json(await ensureSfxLibrary())))
core.get('/media/:id', wrap((req, res) => { const m = media.get(pid(req)); if (!m) throw new HttpError(404, 'Not found'); res.json(m) }))

// ───────── jobs ─────────
core.get('/jobs', wrap((_req, res) => res.json(listJobs())))
core.get('/jobs/:id', wrap((req, res) => { const j = getJob(pid(req)); if (!j) throw new HttpError(404, 'Job not found'); res.json(j) }))
core.post('/jobs/:id/cancel', wrap((req, res) => res.json({ ok: cancelJob(pid(req)) })))

// ───────── exports ─────────
core.get('/exports', wrap((_req, res) => res.json(exportsStore.list().map((r) => (r.status === 'queued' ? { ...r, queuePosition: queuePosition(r.id) } : r)))))
core.post('/projects/:id/export', wrap((req, res) => {
  // The client sends the live project snapshot so the render always matches what the user sees (and autosave lag can't matter).
  const body = z.object({ options: z.unknown(), project: ProjectSchema.optional() }).parse(req.body)
  if (body.project && body.project.id !== pid(req)) throw new HttpError(400, 'Project id mismatch')
  res.status(202).json(startExport(pid(req), body.options, body.project))
}))
core.delete('/exports/:id', wrap((req, res) => {
  const r = exportsStore.get(pid(req))
  if (r?.status === 'running' || r?.status === 'queued') cancelJob(pid(req))
  rmSync(exportDir(pid(req)), { recursive: true, force: true })
  exportsStore.remove(pid(req))
  res.json({ ok: true })
}))

// ───────── templates ─────────
core.get('/templates', wrap((_req, res) => res.json(templates.list())))
core.post('/templates', wrap((req, res) => res.status(201).json(templates.save(TemplateSchema.parse(req.body)))))
core.patch('/templates/:id', wrap((req, res) => {
  const t = templates.list().find((x) => x.id === pid(req))
  if (!t) throw new HttpError(404, 'Template not found')
  res.json(templates.save({ ...t, name: z.object({ name: z.string().min(1).max(80) }).parse(req.body).name }))
}))
core.delete('/templates/:id', wrap((req, res) => { templates.remove(pid(req)); res.json({ ok: true }) }))

// ───────── error handling ─────────
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message })
  if (err instanceof ZodError) return void res.status(400).json({ error: 'Validation failed', issues: err.issues.slice(0, 8).map((i) => `${i.path.join('.')}: ${i.message}`) })
  if (err instanceof multer.MulterError) return void res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large' : err.message })
  console.error(err)
  res.status(500).json({ error: err instanceof Error ? err.message : 'Internal error' })
}
