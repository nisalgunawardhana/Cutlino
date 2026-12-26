// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// End-to-end check of "follow the speaker's face": builds a landscape clip where the speaker drifts left↔right, runs the
// real /api/ai/reframe job against a running API server, exports 9:16 and saves stills so the framing can be inspected.
// Usage: PORT=8799 VIRELLO_DATA_DIR=<dir> tsx server/index.ts &   then   tsx scripts/smoke-vertical.ts <source-portrait.mp4> <outdir> [port]
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { FONTS_DIR } from '../server/config'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { emptyProject } from '../shared/types'

const [src, outArg, port = '8799'] = process.argv.slice(2)
const out = resolve(outArg ?? '/tmp/virello-vertical')
mkdirSync(out, { recursive: true })
const land = resolve(out, 'landscape.mp4')
const g = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-ss', '2', '-t', '8', '-i', src, '-f', 'lavfi', '-i', 'color=c=0x33414f:s=1920x1080:r=30:d=8', '-filter_complex', "[0:v]scale=-2:1080[v];[1:v][v]overlay=x='300+700*(0.5-0.5*cos(t*0.9))':shortest=1,format=yuv420p[o]", '-map', '[o]', '-map', '0:a?', '-c:v', 'libx264', '-c:a', 'aac', land])
if (g.code) throw new Error(g.stderr)
const vid = await ingestFile(land, 'landscape.mp4', 'video/mp4')
const ctx = { media: { [vid.id]: vid } as Record<string, any> }
let p = emptyProject('Vertical smoke', { width: 1920, height: 1080 })
p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id }, ctx)
p = applyCommand(p, { action: 'set_format', platform: 'tiktok' }, ctx)
const clip = p.clips[0]
const api = `http://127.0.0.1:${port}`
const post = await (await fetch(`${api}/api/ai/reframe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: p, clipId: clip.id, zoom: 1, subject: 'auto', smooth: 'normal' }) })).json() as { job: { id: string } }
let job: any
for (let i = 0; i < 120; i++) { job = await (await fetch(`${api}/api/jobs/${post.job.id}`)).json(); if (['done', 'error', 'cancelled'].includes(job.status)) break; await new Promise((r) => setTimeout(r, 500)) }
if (job.status !== 'done') { console.log('✗ reframe job', job); process.exit(1) }
const r = job.result
console.log('tracked', r.tracked, 'subject', r.subject, 'coverage', r.coverage.toFixed(2), 'keys', r.reframe.keyframes.length, 'cx range', Math.min(...r.reframe.keyframes.map((k: any) => k.cx)).toFixed(2), Math.max(...r.reframe.keyframes.map((k: any) => k.cx)).toFixed(2))
p = applyCommand(p, { action: 'set_reframe', target: clip.id, reframe: r.reframe }, ctx)
const work = resolve(out, 'work'); mkdirSync(work, { recursive: true })
try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
const plan = planRender(p, { ...exportPresetFor('tiktok'), width: 540, height: 960 }, work, (id) => media.get(id))
writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
const rr = await runFfmpeg([...plan.args, 'out.mp4'], { cwd: work })
if (rr.code) { console.log('✗ render', rr.stderr.split('\n').slice(-5).join('\n')); process.exit(1) }
const ts = [0.5, 2.0, 3.5, 5.0, 6.5]
await run(FFMPEG, ['-y', '-v', 'error', '-i', resolve(work, 'out.mp4'), '-vf', `select='${ts.map((t) => `lt(abs(t-${t}),0.02)`).join('+')}',scale=270:-1,tile=${ts.length}x1`, '-frames:v', '1', '-vsync', '0', resolve(out, 'strip.png')])
await run(FFMPEG, ['-y', '-v', 'error', '-i', land, '-vf', `select='${ts.map((t) => `lt(abs(t-${t}),0.02)`).join('+')}',scale=480:-1,tile=${ts.length}x1`, '-frames:v', '1', '-vsync', '0', resolve(out, 'src_strip.png')])
console.log('rendered', resolve(out, 'strip.png'))
