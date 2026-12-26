// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { Router } from 'express'
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import { ProjectSchema, type Project } from '../../shared/types'
import { projectDuration } from '../../shared/timeline'
import { exportPresetFor } from '../../shared/formats'
import { DATA_DIR, TMP_DIR } from '../config'
import { run, runFfmpeg, FFMPEG } from '../ffmpeg'
import { submitJob } from '../jobs'
import { media } from '../store'
import { effectiveProject, planRender } from '../render/build'
import { measureForLoudnorm } from '../render/loudness'
import { wrap } from './core'

export const audio = Router()
export const PREVIEW_DIR = resolve(DATA_DIR, 'previews')
mkdirSync(PREVIEW_DIR, { recursive: true })

/** Previews are throw-away: delete anything older than an hour. */
function sweep() {
  for (const d of readdirSync(PREVIEW_DIR)) { try { if (Date.now() - statSync(resolve(PREVIEW_DIR, d)).mtimeMs > 3_600_000) rmSync(resolve(PREVIEW_DIR, d), { recursive: true, force: true }) } catch { /* ignore */ } }
}

export interface LoudnessReport { lufs: number | null; truePeak: number | null; noiseFloor: number | null }

/** Integrated loudness, true peak and noise floor of an audio file (EBU R128 via ffmpeg). */
export async function measureAudio(file: string): Promise<LoudnessReport> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', 'astats=measure_perchannel=none:measure_overall=Noise_floor,ebur128=peak=true:framelog=quiet', '-f', 'null', '-'])
  const num = (re: RegExp) => { const m = r.stderr.match(re); const v = m ? parseFloat(m[1]) : NaN; return Number.isFinite(v) ? +v.toFixed(1) : null }
  return { lufs: num(/I:\s+(-?[\d.]+) LUFS/), truePeak: num(/Peak:\s+(-?[\d.]+) dBFS/), noiseFloor: num(/Noise floor dB:\s+(-?[\d.]+)/) }
}

/** The same project with every clean-up switched off — the “before” of an A/B comparison. */
export function withoutCleanup(p: Project): Project {
  return { ...p, clips: p.clips.map((c) => ({ ...c, audio: { ...c.audio, denoise: false, enhanceVoice: false, voiceClean: 0, leveler: false, deHum: false, lowCut: false, gate: false, deClick: false, deEss: false } })) }
}

audio.post('/preview', wrap((req, res) => {
  const b = z.object({ project: ProjectSchema, start: z.number().min(0).default(0), duration: z.number().min(2).max(30).default(10), loudness: z.number().min(-30).max(-8).nullable().optional() }).parse(req.body)
  sweep()
  const total = projectDuration(b.project)
  const start = Math.max(0, Math.min(b.start, Math.max(0, total - 2)))
  const end = Math.min(total, start + b.duration)
  const job = submitJob('audio-preview', 'Audio preview', async (ctx) => {
    const id = nanoid(8).replace(/[^A-Za-z0-9]/g, 'x')
    const dir = resolve(PREVIEW_DIR, id)
    const work = resolve(TMP_DIR, `ap_${id}`)
    mkdirSync(dir, { recursive: true }); mkdirSync(work, { recursive: true })
    try {
      const out: Record<string, LoudnessReport & { url: string }> = {}
      for (const [i, variant] of (['original', 'cleaned'] as const).entries()) {
        ctx.progress(i * 0.45, variant === 'original' ? 'Rendering the original…' : 'Rendering with clean-up…')
        const proj = variant === 'original' ? withoutCleanup(b.project) : b.project
        const opts = { ...exportPresetFor('youtube-hd'), range: { start, end }, loudness: variant === 'cleaned' ? b.loudness ?? null : null }
        const loud = opts.loudness != null ? await measureForLoudnorm(effectiveProject(proj, opts), opts, work, (m) => media.get(m), ctx.signal).catch(() => undefined) : undefined
        const plan = planRender(proj, opts, work, (m) => media.get(m), undefined, { audioOnly: true, loudnormMeasured: loud })
        writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
        const file = resolve(dir, `${variant}.mp3`)
        const r = await runFfmpeg([...plan.args, file], { cwd: work, signal: ctx.signal })
        if (r.code !== 0) throw new Error(`Audio render failed: ${r.stderr.split('\n').filter(Boolean).slice(-3).join(' | ')}`)
        out[variant] = { ...(await measureAudio(file)), url: `/files/previews/${id}/${variant}.mp3` }
      }
      return { start, duration: end - start, ...out }
    } finally { rmSync(work, { recursive: true, force: true }) }
  })
  res.status(202).json({ job })
}))
