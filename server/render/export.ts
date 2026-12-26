// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { existsSync, mkdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nanoid } from 'nanoid'
import type { ExportOptions, ExportRecord, Project } from '../../shared/types'
import { ExportOptionsSchema } from '../../shared/types'
import { FONTS_DIR, LIMITS } from '../config'
import { runFfmpeg } from '../ffmpeg'
import { submitJob } from '../jobs'
import { exportDir, exportsStore, HttpError, media, projects } from '../store'
import { audioArgs, containerArgs, effectiveProject, planRender } from './build'
import { planSegments } from './segments'
import { hardwareEncoder } from './encoders'
import { maxClipsPerPass } from '../system'
import { emojiPlacements } from '../../shared/captions'
import { applyDissolves } from '../../shared/effects'
import { behindLayers } from '../../shared/behind'
import { projectDuration } from '../../shared/timeline'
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
    // a junction needs no administrator rights on Windows (a directory symlink does)
    try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), process.platform === 'win32' ? 'junction' : 'dir') } catch { /* exists */ }
    rec.status = 'running'; exportsStore.upsert(rec)
    try {
      ctx.message('Measuring captions…')
      const W = Math.max(2, Math.round(opts.width / 2) * 2), H = Math.max(2, Math.round(opts.height / 2) * 2)
      const measure = await measureCaptions(effectiveProject(project, opts), { width: W, height: H, burnCaptions: opts.burnCaptions, textScale: emScale }, work, ctx.signal).catch(() => undefined)
      const extraMeasures: Awaited<ReturnType<typeof measureCaptions>>[] = []
      for (const track of effectiveProject(project, opts).extraCaptions ?? []) extraMeasures.push(await measureCaptions({ ...project, clips: [], captions: track }, { width: W, height: H, burnCaptions: opts.burnCaptions, textScale: emScale }, work, ctx.signal).catch(() => undefined))
      let loud: Awaited<ReturnType<typeof measureForLoudnorm>>
      if (opts.loudness != null) { ctx.message('Measuring loudness…'); loud = await measureForLoudnorm(effectiveProject(project, opts), opts, work, (mid) => media.get(mid), ctx.signal).catch(() => undefined) }
      const getMedia = (mid: string) => media.get(mid)
      const outName = `output.${ext}`
      let lastSave = 0
      const report = (p: number, msg: string) => {
        ctx.progress(Math.min(0.99, p), msg)
        if (Date.now() - lastSave > 1000) { lastSave = Date.now(); rec.progress = Math.min(0.99, p); exportsStore.upsert(rec) }
      }
      /** runs one FFmpeg pass; false = cancelled */
      const pass = async (args: string[], onSeconds: (s: number) => void) => {
        const res = await runFfmpeg(args, { cwd: work, signal: ctx.signal, onProgress: onSeconds })
        if (ctx.signal.aborted) return false
        if (res.code !== 0) throw new Error(`FFmpeg failed (exit ${res.code}): ${res.stderr.split('\n').filter(Boolean).slice(-6).join(' | ')}`)
        return true
      }
      const prepare = (plan: ReturnType<typeof planRender>) => {
        writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
        if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
        return plan
      }

      const render = async (hardware: Awaited<ReturnType<typeof hardwareEncoder>>) => {
        rec.encoder = hardware ?? 'software'
        const shown = effectiveProject(project, opts)
        const duration = Math.max(0.1, projectDuration(shown))
        const pictures = applyDissolves(shown.clips).filter((c) => (c.type === 'video' || c.type === 'image' || c.type === 'background' || c.type === 'adjustment') && !shown.tracks.find((t) => t.id === c.trackId)?.hidden)
        const layers = behindLayers(shown, pictures)
        const drawnClips = [...layers.under, ...layers.behind, ...layers.subjects.map((s) => s.clip), ...layers.over]
        // an emoji pops in when it appears, so a pass should not start in the middle of one
        const emoji = opts.burnCaptions && shown.captions?.visible ? emojiPlacements(shown.captions.cues, shown.captions.style, W, H) : []
        const segments = planSegments(drawnClips, duration, opts.fps, maxClipsPerPass(W, H), emoji)

        if (segments.length === 1) {
          ctx.message('Rendering with FFmpeg…')
          const plan = prepare(planRender(project, opts, work, getMedia, measure, { loudnormMeasured: loud, hardware, extraMeasures }))
          return pass([...plan.args, outName], (s) => report(s / plan.duration, `Rendering ${Math.round(Math.min(0.99, s / plan.duration) * 100)}%`))
        }

        ctx.message('Mixing audio…')
        const audioName = `audio.${ext === 'mp4' ? 'm4a' : ext}`
        const audio = prepare(planRender(project, opts, work, getMedia, undefined, { audioOnly: true, loudnormMeasured: loud, audioArgs: audioArgs(opts) }))
        if (!(await pass([...audio.args, audioName], () => report(0.02, 'Mixing audio…')))) return false

        const parts: string[] = []
        for (const [i, window] of segments.entries()) {
          const part = `part${String(i).padStart(4, '0')}.${ext}`
          const plan = prepare(planRender(project, opts, work, getMedia, measure, { videoOnly: true, window, hardware, extraMeasures }))
          const label = `Rendering part ${i + 1} of ${segments.length}`
          ctx.message(label)
          if (!(await pass([...plan.args, part], (s) => report(0.05 + 0.92 * ((window.from + Math.min(s, plan.duration)) / duration), label)))) return false
          parts.push(part)
        }

        report(0.98, 'Joining parts…')
        writeFileSync(resolve(work, 'parts.txt'), parts.map((p) => `file '${p}'`).join('\n'))
        return pass(['-y', '-f', 'concat', '-safe', '0', '-i', 'parts.txt', '-i', audioName, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', ...(opts.codec === 'h265' ? ['-tag:v', 'hvc1'] : []), ...containerArgs(opts), '-t', duration.toFixed(3), outName], () => {})
      }

      // "High" quality stays on the CPU encoder, which gives the best picture for the size
      const hardware = opts.hardware && opts.speed !== 'quality' ? await hardwareEncoder(opts.codec) : null
      let finished: boolean
      try { finished = await render(hardware) }
      catch (e) {
        if (!hardware || ctx.signal.aborted) throw e
        console.warn('[export] hardware encoder failed, retrying on the CPU:', (e as Error).message)
        ctx.message('Graphics encoder failed — retrying on the CPU…')
        finished = await render(null)
      }
      if (!finished) { rec.status = 'cancelled'; exportsStore.upsert(rec); return null }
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

const sanitize = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'cutlino_export'
export const exportExists = (id: string) => existsSync(exportDir(id))
export type { ExportOptions }
