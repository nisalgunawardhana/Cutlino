// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// End-to-end smoke test of the export engine on synthetic media. Usage: VIRELLO_DATA_DIR=/tmp/x tsx scripts/smoke-render.ts <outdir>
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run, probe, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { emptyProject, newClip, defaultTextStyle } from '../shared/types'
import { FONTS_DIR } from '../server/config'
import { CAPTION_PRESETS } from '../shared/presets'

const out = resolve(process.argv[2] ?? '/tmp/virello-smoke')
mkdirSync(out, { recursive: true })
const gen = async (name: string, args: string[]) => { const f = resolve(out, name); await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', ...args, f]); return f }

const v1 = await gen('a.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'])
const v2 = await gen('b.mp4', ['-f', 'lavfi', '-i', 'smptebars=s=720x1280:r=25:d=3', '-f', 'lavfi', '-i', 'sine=f=880:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'])
const mus = await gen('m.mp3', ['-f', 'lavfi', '-i', 'sine=f=220:d=10'])
const a = await ingestFile(v1, 'a.mp4', 'video/mp4')
const b = await ingestFile(v2, 'b.mp4', 'video/mp4')
const m = await ingestFile(mus, 'm.mp3', 'audio/mpeg')
console.log('ingested', a.id, a.width, a.height, a.duration.toFixed(2), a.thumbUrl, '|', b.width, b.height, '|', m.kind, m.waveformUrl)

let p = emptyProject('Smoke සිංහල', { width: 1080, height: 1920, fps: 30 })
const ctx = { media: { [a.id]: a, [b.id]: b, [m.id]: m } }
p = applyCommand(p, { action: 'add_media_clip', mediaId: a.id }, ctx)
p = applyCommand(p, { action: 'add_media_clip', mediaId: b.id, start: 4 }, ctx)
p = applyCommand(p, { action: 'add_media_clip', mediaId: m.id, role: 'music' }, ctx)
const c0 = p.clips[0]
p = applyCommand(p, { action: 'split', target: c0.id, at: 2 }, ctx)
p = applyCommand(p, { action: 'apply_preset', target: p.clips[0].id, preset: 'teal-orange' }, ctx)
p = applyCommand(p, { action: 'set_transform', target: p.clips[0].id, settings: { fit: 'cover' } }, ctx)
p = applyCommand(p, { action: 'add_transition', target: p.clips[1].id, type: 'fade', duration: 0.5, edge: 'in' }, ctx)
p = applyCommand(p, { action: 'add_transition', target: p.clips[2].id, type: 'slide-left', duration: 0.5, edge: 'in' }, ctx)
p = applyCommand(p, { action: 'add_text', content: 'Cutlino ✦', start: 0.5, duration: 3, style: { ...defaultTextStyle(), size: 90 } }, ctx)
p = applyCommand(p, { action: 'set_audio', target: p.clips.find((c) => c.type === 'audio')!.id, settings: { volume: 0.4, duck: true, role: 'music', fadeOut: 1 } }, ctx)
p.captions = { language: 'si', provider: 'test', visible: true, style: { ...CAPTION_PRESETS.find((x) => x.id === 'sinhala-social')!.style }, cues: [
  { id: 'q1', start: 0.2, end: 2.2, text: 'ආයුබෝවන් මම ඔබට සුබ පැතුම් එවනවා' },
  { id: 'q2', start: 2.4, end: 4.5, text: 'Hello everyone, මෙය Cutlino එකකි' },
  { id: 'q3', start: 4.6, end: 6.8, text: 'ශ්‍රී ලංකාවේ සුන්දර දසුන් බලන්න' },
] }
const opts = { ...exportPresetFor('shorts'), width: 540, height: 960, crf: 24 }
const work = resolve(out, 'work'); mkdirSync(work, { recursive: true })
try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch {}
const plan = planRender(p, opts, work, (id) => media.get(id))
writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
console.log(plan.filterGraph.slice(0, 3000))
const t0 = Date.now()
const r = await runFfmpeg([...plan.args, 'out.mp4'], { cwd: work, onProgress: (s) => process.stdout.write(`\r${(s / plan.duration * 100).toFixed(0)}%`) })
console.log('\nffmpeg exit', r.code, (Date.now() - t0) + 'ms')
if (r.code !== 0) { console.log(r.stderr.slice(-2500)); process.exit(1) }
const info = await probe(resolve(work, 'out.mp4'))
console.log(JSON.stringify(info))
for (const t of [1, 3, 5, 6.5]) await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(t), '-i', resolve(work, 'out.mp4'), '-frames:v', '1', resolve(out, `frame_${t}.png`)])
