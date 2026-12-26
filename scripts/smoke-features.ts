// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Exercises every filter path of the export compiler and checks FFmpeg accepts the graph.
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-features.ts <outdir>
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, probe, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { FONTS_DIR } from '../server/config'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { emptyProject, newClip, defaultGrade } from '../shared/types'

const out = resolve(process.argv[2] ?? '/tmp/virello-features')
mkdirSync(out, { recursive: true })
const gen = async (name: string, args: string[]) => { const f = resolve(out, name); const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', ...args, f]); if (r.code) throw new Error(r.stderr); return f }

const vid = await ingestFile(await gen('v.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']), 'v.mp4', 'video/mp4')
const img = await ingestFile(await gen('i.png', ['-f', 'lavfi', '-i', 'color=c=red:s=400x300:d=1', '-frames:v', '1']), 'logo.png', 'image/png')
const mus = await ingestFile(await gen('m.wav', ['-f', 'lavfi', '-i', 'sine=f=200:d=8']), 'm.wav', 'audio/wav')
const cube = resolve(out, 'warm.cube')
const N = 17
let body = `TITLE "t"\nLUT_3D_SIZE ${N}\n`
for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) body += `${Math.min(1, (r / (N - 1)) * 1.1)} ${g / (N - 1)} ${(b / (N - 1)) * 0.85}\n`
writeFileSync(cube, body)
const lut = await ingestFile(cube, 'warm.cube', 'text/plain')
const media0: Record<string, any> = { [vid.id]: vid, [img.id]: img, [mus.id]: mus }
const ctx = { media: media0 }

let p = emptyProject('Feature smoke', { width: 720, height: 1280, fps: 30 })
p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id }, ctx)
p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id, start: 6 }, ctx)
p = applyCommand(p, { action: 'add_media_clip', mediaId: img.id, trackId: 'v3', start: 1 }, ctx)
p = applyCommand(p, { action: 'add_media_clip', mediaId: mus.id, role: 'music', volume: 0.5 }, ctx)
const [a, b, logo, music] = p.clips
p = applyCommand(p, { action: 'add_background', start: 0, duration: 12, background: { kind: 'gradient', from: '#ff0066', to: '#3300ff', angle: 45 }, trackId: 'v1' }, ctx)
p.tracks.unshift({ id: 'vb', kind: 'video', name: 'BG', muted: false, hidden: false, locked: false })
p.clips[p.clips.length - 1].trackId = 'vb'
p = applyCommand(p, { action: 'set_speed', target: a.id, speed: 2 }, ctx)
p = applyCommand(p, { action: 'set_speed', target: b.id, speed: 0.5 }, ctx)
p = applyCommand(p, { action: 'set_transform', target: a.id, settings: { scale: 0.6, rotation: 12, flipH: true, opacity: 0.9, crop: { l: 0.1, t: 0.05, r: 0.1, b: 0.05 }, x: 0.1 } }, ctx)
p = applyCommand(p, { action: 'set_transform', target: logo.id, settings: { scale: 0.3, x: -0.3, y: -0.4 } }, ctx)
p = applyCommand(p, { action: 'add_transition', target: a.id, type: 'slide-left', duration: 0.4, edge: 'in' }, ctx)
p = applyCommand(p, { action: 'add_transition', target: a.id, type: 'slide-up', duration: 0.4, edge: 'out' }, ctx)
p = applyCommand(p, { action: 'add_transition', target: b.id, type: 'zoom', duration: 0.5, edge: 'in' }, ctx)
p = applyCommand(p, { action: 'add_transition', target: logo.id, type: 'fade', duration: 0.5, edge: 'out' }, ctx)
p = applyCommand(p, { action: 'adjust_color', target: b.id, settings: { ...defaultGrade(), exposure: 0.3, contrast: 0.2, saturation: 0.3, vibrance: 0.2, temperature: 0.2, tint: 0.1, hue: 10, sharpness: 0.4, clarity: 0.3, vignette: 0.5, glow: 0.4, fade: 0.1,
  curves: { master: [{ x: 0.3, y: 0.2 }, { x: 0.7, y: 0.8 }], r: [{ x: 0.5, y: 0.6 }], g: [], b: [] }, wheels: { lift: { r: 0.1, g: 0, b: -0.1 }, gamma: { r: 0, g: 0.1, b: 0 }, gain: { r: 0, g: 0, b: 0.1 } }, lut: { mediaId: lut.id, strength: 0.6 } } }, ctx)
p = applyCommand(p, { action: 'set_blur', target: logo.id, blur: 0.3 }, ctx)
p = applyCommand(p, { action: 'set_audio', target: music.id, settings: { duck: true, role: 'music', fadeIn: 1, fadeOut: 1, volume: 0.6 } }, ctx)
p = applyCommand(p, { action: 'set_audio', target: a.id, settings: { denoise: true, enhanceVoice: true, role: 'voice', fadeIn: 0.3 } }, ctx)
p = applyCommand(p, { action: 'add_text', content: 'Hello\nWorld', start: 0.5, duration: 4, animation: 'typewriter' }, ctx)
p = applyCommand(p, { action: 'add_text', content: 'Pop!', start: 5, duration: 3, animation: 'pop' }, ctx)
p.captions = { language: 'en', provider: null, visible: true, style: { ...(await import('../shared/presets')).CAPTION_PRESETS[2].style }, cues: [{ id: 'c', start: 0.2, end: 3.2, text: 'karaoke style words highlight here' }] }
void newClip

const cases: [string, Partial<ReturnType<typeof exportPresetFor>>][] = [
  ['h264', {}], ['h265', { codec: 'h265' }], ['vp9', { codec: 'vp9', container: 'webm', crf: 35 }], ['range', { range: { start: 2, end: 7 } }], ['bitrate', { videoBitrate: 4000 }],
]
let failed = 0
for (const [name, over] of cases) {
  const work = resolve(out, `work_${name}`)
  mkdirSync(work, { recursive: true })
  try { symlinkSync(FONTS_DIR, resolve(work, 'fonts'), 'dir') } catch { /* exists */ }
  const opts = { ...exportPresetFor('shorts'), width: 360, height: 640, ...over }
  const plan = planRender(p, opts, work, (id) => media.get(id))
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
  if (plan.assText) writeFileSync(resolve(work, 'subs.ass'), plan.assText)
  const outFile = `out.${opts.container}`
  const r = await runFfmpeg([...plan.args, outFile], { cwd: work })
  if (r.code !== 0) { failed++; console.log(`✗ ${name}`, r.stderr.split('\n').filter(Boolean).slice(-5).join('\n')); continue }
  const info = await probe(resolve(work, outFile))
  console.log(`✓ ${name}: ${info.videoCodec}/${info.audioCodec} ${info.width}x${info.height} ${info.duration.toFixed(2)}s (expected ${name === 'range' ? '5.00' : plan.duration.toFixed(2)})`)
  if (name === 'h264') for (const t of [1, 3, 7.5, 9]) await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(t), '-i', resolve(work, outFile), '-frames:v', '1', resolve(out, `f_${t}.png`)])
}
process.exit(failed ? 1 : 0)
