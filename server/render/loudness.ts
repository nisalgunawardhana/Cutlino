// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Two-pass loudness normalisation: pass 1 measures the real mix, pass 2 (inside the export graph) applies an exact linear gain. */
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ExportOptions, MediaAsset, Project } from '../../shared/types'
import { FFMPEG, run, runFfmpeg } from '../ffmpeg'
import { planRender } from './build'

export interface LoudnormMeasure { i: number; tp: number; lra: number; thresh: number; offset: number }

export async function measureForLoudnorm(project: Project, opts: ExportOptions, work: string, getMedia: (id: string) => MediaAsset | null, signal?: AbortSignal): Promise<LoudnormMeasure | undefined> {
  if (opts.loudness == null) return undefined
  const plan = planRender(project, { ...opts, loudness: null }, work, getMedia, undefined, { audioOnly: true, audioArgs: ['-c:a', 'pcm_s16le'] })
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph) // the plan always reads `filters.txt`; render the mix to a temporary wav
  const wav = 'loud_pre.wav'
  const r = await runFfmpeg([...plan.args, wav], { cwd: work, signal })
  if (r.code !== 0) return undefined
  const m = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', resolve(work, wav), '-af', `loudnorm=I=${opts.loudness}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'], { signal })
  const json = m.stderr.match(/\{[\s\S]*?"target_offset"[\s\S]*?\}/)?.[0]
  if (!json) return undefined
  try {
    const j = JSON.parse(json) as Record<string, string>
    const num = (k: string) => parseFloat(j[k])
    const out = { i: num('input_i'), tp: num('input_tp'), lra: num('input_lra'), thresh: num('input_thresh'), offset: num('target_offset') }
    return Object.values(out).every(Number.isFinite) && out.i > -69 ? out : undefined // silent mix → nothing to normalise
  } catch { return undefined }
}
