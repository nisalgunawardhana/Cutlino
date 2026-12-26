// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Renders rounded caption boxes, keyword colours and emoji stickers through the real export compiler and saves stills.
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-boxes.ts <outdir> [presetId…]
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { effectiveProject, planRender } from '../server/render/build'
import { measureCaptions } from '../server/render/measure'
import { FONTS_DIR } from '../server/config'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { emptyProject, type Cue } from '../shared/types'
import { defaultCaptionStyle } from '../shared/presets'

const out = resolve(process.argv[2] ?? '/tmp/virello-boxes')
mkdirSync(out, { recursive: true })
const gen = async (name: string, args: string[]) => { const f = resolve(out, name); const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', ...args, f]); if (r.code) throw new Error(r.stderr); return f }
const vid = await ingestFile(await gen('v.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']), 'v.mp4', 'video/mp4')
const ctx = { media: { [vid.id]: vid } as Record<string, any> }
const mk = (id: string, t0: number, text: string): Cue => { let t = t0; const words = text.split(' ').map((w) => { const x = { text: w, start: t, end: t + 0.4 }; t += 0.45; return x }); return { id, start: t0, end: t, text, words } }
let p0 = emptyProject('Boxes', { width: 1080, height: 1920 })
p0 = applyCommand(p0, { action: 'add_media_clip', mediaId: vid.id }, ctx)
const cues = [mk('a', 0, 'Win a FREE phone and 500 dollars today'), mk('b', 3, 'මේක බලන්නම ඕනේ Hello everyone')]
p0 = { ...p0, captions: { language: 'en', provider: 'x', visible: true, style: defaultCaptionStyle(), cues } }
const ids = process.argv.slice(3).length ? process.argv.slice(3) : ['pill-pink', 'tag-mint', 'news-lower', 'sinhala-pill', 'highlight-box']
const work = resolve(out, 'work'); mkdirSync(work, { recursive: true })
try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
let failed = 0
for (const [i, id] of ids.entries()) {
  let p = applyCommand(p0, { action: 'set_caption_style', preset: id }, ctx)
  p = applyCommand(p, { action: 'highlight_keywords', color: '#ffe600', scale: 1.15 }, ctx)
  p = applyCommand(p, { action: 'add_emojis', density: 1 }, ctx)
  const opts = { ...exportPresetFor('tiktok'), range: null }
  const measure = await measureCaptions(effectiveProject(p, opts), { width: 1080, height: 1920, burnCaptions: true }, work)
  console.log(id, measure ? `measured ${measure.lines.size} lines; latin v=${JSON.stringify(measure.v.latin)}` : 'NO MEASURE (estimated)')
  const plan = planRender(p, { ...opts, width: 1080, height: 1920 }, work, (m) => media.get(m), measure)
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
  if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
  const r = await runFfmpeg([...plan.args, '-t', '5', 'out.mp4'], { cwd: work })
  if (r.code) { failed++; console.log('✗', id, r.stderr.split('\n').slice(-6).join('\n')); continue }
  for (const [k, t] of [1.0, 3.9].entries()) await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(t), '-i', resolve(work, 'out.mp4'), '-frames:v', '1', '-vf', 'crop=1080:760:0:1000', resolve(out, `${String(i).padStart(2, '0')}_${id}_${k}.png`)])
}
console.log(failed ? `${failed} failed` : 'rendered')
process.exit(failed ? 1 : 0)
