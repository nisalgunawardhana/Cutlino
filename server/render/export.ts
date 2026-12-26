import { existsSync, mkdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nanoid } from 'nanoid'
import type { ExportOptions, ExportRecord, Project } from '../../shared/types'
import { ExportOptionsSchema } from '../../shared/types'
import { FONTS_DIR, LIMITS } from '../config'
import { runFfmpeg } from '../ffmpeg'
import { submitJob } from '../jobs'
import { exportDir, exportsStore, HttpError, media, projects } from '../store'
import { effectiveProject, planRender } from './build'
import { missingSubjects } from '../../shared/behind'
import { measureCaptions } from './measure'
import { emScale } from './fontmetrics'
import { measureForLoudnorm } from './loudness'

export function startExport(projectId: string, optsRaw: unknown, projectOverride?: Project) {
  const opts = ExportOptionsSchema.parse(optsRaw)
  if (opts.width * opts.height > LIMITS.maxExportPixels * 1.01) throw new HttpError(400, 'Resolution exceeds the 4K limit')
  const project = projectOverride ?? projects.get(projectId)
  if (!project) throw new HttpError(404, 'Project not found')
  if (!project.clips.length) throw new HttpError(400, 'The timeline is empty')
  const drawn = effectiveProject(project, opts)
  if (missingSubjects(opts.burnCaptions ? drawn : { ...drawn, captions: null }).length) throw new HttpError(400, 'A “Behind me” item or caption covers a stretch where you are not cut out yet. Press “Cut me out” on the item, or in Captions → Templates.')

  const id = `exp_${nanoid(8).replace(/[^A-Za-z0-9]/g, 'x')}`
  const ext = opts.container
  const rec: ExportRecord = { id, projectId: project.id, projectName: project.name, createdAt: new Date().toISOString(), status: 'queued', progress: 0, preset: opts }
  exportsStore.upsert(rec)

  submitJob('export', `Export “${project.name}”`, async (ctx) => {
    const t0 = Date.now()
    const dir = exportDir(id)
    const work = resolve(dir, 'work')
    mkdirSync(work, { recursive: true })
    try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
    rec.status = 'running'; exportsStore.upsert(rec)
    try {
      ctx.message('Measuring captions…')
      const W = Math.max(2, Math.round(opts.width / 2) * 2), H = Math.max(2, Math.round(opts.height / 2) * 2)
      const measure = await measureCaptions(effectiveProject(project, opts), { width: W, height: H, burnCaptions: opts.burnCaptions, textScale: emScale }, work, ctx.signal).catch(() => undefined)
      let loud
      if (opts.loudness != null) { ctx.message('Measuring loudness…'); loud = await measureForLoudnorm(effectiveProject(project, opts), opts, work, (mid) => media.get(mid), ctx.signal).catch(() => undefined) }
      const plan = planRender(project, opts, work, (mid) => media.get(mid), measure, { loudnormMeasured: loud })
      writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
      if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
      const outName = `output.${ext}`
      ctx.message('Rendering with FFmpeg…')
      let lastSave = 0
      const res = await runFfmpeg([...plan.args, outName], {
        cwd: work, signal: ctx.signal,
        onProgress: (s) => {
          const p = Math.min(0.99, s / plan.duration)
          ctx.progress(p, `Rendering ${Math.round(p * 100)}%`)
          if (Date.now() - lastSave > 1000) { lastSave = Date.now(); rec.progress = p; exportsStore.upsert(rec) }
        },
      })
      if (ctx.signal.aborted) { rec.status = 'cancelled'; exportsStore.upsert(rec); return null }
      if (res.code !== 0) throw new Error(`FFmpeg failed (exit ${res.code}): ${res.stderr.split('\n').filter(Boolean).slice(-6).join(' | ')}`)
      const final = resolve(dir, `${sanitize(project.name)}.${ext}`)
      renameSync(resolve(work, outName), final)
      rec.status = 'done'; rec.progress = 1; rec.size = statSync(final).size; rec.durationMs = Date.now() - t0
      rec.url = `/files/exports/${id}/${encodeURIComponent(sanitize(project.name))}.${ext}`
      exportsStore.upsert(rec)
      return rec
    } catch (e) {
      if (!ctx.signal.aborted) { rec.status = 'error'; rec.error = e instanceof Error ? e.message : String(e); exportsStore.upsert(rec) }
      throw e
    } finally {
      if (!process.env.VIRELLO_KEEP_WORK) rmSync(work, { recursive: true, force: true })
    }
  }, { id, lane: 'export', onFinish: (j) => { if (j.status === 'cancelled') { rec.status = 'cancelled'; exportsStore.upsert(rec) } } })
  return rec
}

const sanitize = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'virello_export'
export const exportExists = (id: string) => existsSync(exportDir(id))
export type { ExportOptions }
