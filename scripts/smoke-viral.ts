// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Renders a project built from a style pack + cold-open teaser + hook + jump-cut zoom + every caption font, to verify the export compiler.
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-viral.ts <outdir>
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, probe, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { FONTS_DIR } from '../server/config'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { CAPTION_PRESETS } from '../shared/presets'
import { emptyProject } from '../shared/types'

const out = resolve(process.argv[2] ?? '/tmp/virello-viral')
mkdirSync(out, { recursive: true })
const gen = async (name: string, args: string[]) => { const f = resolve(out, name); const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', ...args, f]); if (r.code) throw new Error(r.stderr); return f }
const vid = await ingestFile(await gen('v.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=12', '-f', 'lavfi', '-i', 'sine=f=300:d=12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']), 'v.mp4', 'video/mp4')
const ctx = { media: { [vid.id]: vid } as Record<string, any> }
let p = emptyProject('Viral smoke', { width: 1080, height: 1920 })
p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id }, ctx)
p = applyCommand(p, { action: 'detach_audio', target: p.clips[0].id }, ctx)
p = applyCommand(p, { action: 'cut_ranges', ranges: [{ start: 4, end: 5 }] }, ctx)
p = applyCommand(p, { action: 'jump_cut_zoom', amount: 1.12 }, ctx)
p = applyCommand(p, { action: 'add_teaser', from: 6, duration: 2, flash: true }, ctx)
p = applyCommand(p, { action: 'apply_style_pack', pack: process.argv[3] ?? 'viral-talking-head', hookText: 'STOP scrolling!' }, ctx)
const only = process.argv[4]
const presets = only ? CAPTION_PRESETS.filter((c) => c.id === only) : CAPTION_PRESETS
const work = resolve(out, 'work'); mkdirSync(work, { recursive: true })
try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
console.log('duration', p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0).toFixed(2))
// one short render per caption preset (range 3.5–4.2 s) → a still of each style
let failed = 0
for (const [i, cp] of presets.entries()) {
  const q = applyCommand({ ...p, captions: { ...p.captions!, cues: [{ id: 'c', start: 3, end: 6, text: i % 2 === 0 ? 'මේක බලන්නම ඕනේ Hello' : 'this is the caption style' }] } }, { action: 'set_caption_style', preset: cp.id }, ctx)
  const opts = { ...exportPresetFor('tiktok'), width: 540, height: 960, range: { start: 3.6, end: 4.2 } }
  const plan = planRender(q, opts, work, (id) => media.get(id))
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
  if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
  const r = await runFfmpeg([...plan.args, 'out.mp4'], { cwd: work })
  if (r.code) { failed++; console.log('✗', cp.id, r.stderr.split('\n').slice(-4).join('\n')); continue }
  await run(FFMPEG, ['-y', '-v', 'error', '-ss', '0.45', '-i', resolve(work, 'out.mp4'), '-frames:v', '1', '-vf', 'crop=540:400:0:500', resolve(out, `c_${String(i).padStart(2, '0')}.png`)])
}
// also a full-length export with hook + teaser to check duration and flash
const full = planRender(p, { ...exportPresetFor('tiktok'), width: 540, height: 960 }, work, (id) => media.get(id))
writeFileSync(resolve(work, 'filters.txt'), full.filterGraph)
if (full.assText) writeFileSync(resolve(work, 'subs.ass'), full.assText)
const r2 = await runFfmpeg([...full.args, 'full.mp4'], { cwd: work })
if (r2.code) { failed++; console.log(r2.stderr.split('\n').slice(-6).join('\n')) } else { const info = await probe(resolve(work, 'full.mp4')); console.log('full ok', info.duration.toFixed(2), 'expected', full.duration.toFixed(2))
  for (const [k, t] of [0.4, 1.0, 2.05, 2.15, 5].entries()) await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(t), '-i', resolve(work, 'full.mp4'), '-frames:v', '1', resolve(out, `f_${k}.png`)]) }
console.log(failed ? `${failed} failed` : 'all caption styles rendered')
process.exit(failed ? 1 : 0)
