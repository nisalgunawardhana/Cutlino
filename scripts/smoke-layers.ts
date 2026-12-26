// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Renders every layer preset over a photo-like test frame through the real export compiler, and a stack of blend modes.
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-layers.ts <outdir> [source.mp4]
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { FONTS_DIR } from '../server/config'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { LAYER_PRESETS } from '../shared/layers'
import { emptyProject } from '../shared/types'

const out = resolve(process.argv[2] ?? '/tmp/virello-layers'); mkdirSync(out, { recursive: true })
let src = process.argv[3]
if (!src) { src = resolve(out, 'src.mp4'); await run(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=540x960:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]) }
const tmp = resolve(out, 'srccopy.mp4'); copyFileSync(src, tmp)
const vid = await ingestFile(tmp, 'v.mp4', 'video/mp4')
const ctx = { media: { [vid.id]: vid } as any }
const work = resolve(out, 'w'); mkdirSync(work, { recursive: true }); try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
let failed = 0
const render = async (name: string, p: ReturnType<typeof emptyProject>, at = 1) => {
  const plan = planRender(p, { ...exportPresetFor('tiktok'), width: 270, height: 480, range: { start: 0, end: 3 } }, work, (id) => media.get(id))
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
  const r = await runFfmpeg([...plan.args, 'o.mp4'], { cwd: work })
  if (r.code) { failed++; console.log('✗', name, r.stderr.split('\n').slice(-4).join('\n')); return }
  await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(at), '-i', resolve(work, 'o.mp4'), '-frames:v', '1', resolve(out, `${name}.png`)])
}
const base = () => { let p = emptyProject('l', { width: 540, height: 960 }); p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id }, ctx); return p }
await render('plain', base())
for (const lp of LAYER_PRESETS) await render(`L_${lp.id}`, applyCommand(base(), { action: 'add_layer', preset: lp.id, start: 0, duration: 4 }, ctx))
// timed layer: only 1.5–2.5 s, with fades; check it is absent at 0.5 s and present at 2 s
let t = applyCommand(base(), { action: 'add_layer', preset: 'sunset-wash', start: 1.5, duration: 1 }, ctx)
await render('timed_before', t, 0.5); await render('timed_during', t, 2)
// two overlapping layers → second track
t = applyCommand(applyCommand(base(), { action: 'add_layer', preset: 'bottom-shade' }, ctx), { action: 'add_layer', preset: 'light-leak' }, ctx)
console.log('layer tracks:', t.tracks.filter((x) => x.id.startsWith('layer')).map((x) => x.id).join(','), '| order:', t.tracks.map((x) => x.id).join(' '))
await render('stack', t)
console.log(failed ? `${failed} failed` : 'all layers rendered'); process.exit(failed ? 1 : 0)
