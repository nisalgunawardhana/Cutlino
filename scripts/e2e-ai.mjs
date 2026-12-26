// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Drives the AI endpoints over HTTP against a running server and renders the results.
// Usage: node scripts/e2e-ai.mjs <video.mp4> <outdir>
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const [file, outDir] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const API = process.env.API ?? 'http://127.0.0.1:8787/api'
const j = async (method, path, body) => {
  const r = await fetch(API + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const t = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(t)}`)
  return t
}
const wait = async (job) => {
  for (;;) {
    const x = await j('GET', `/jobs/${job.id}`)
    process.stdout.write(`\r  ${x.label}: ${x.status} ${(x.progress * 100).toFixed(0)}% ${x.message.slice(0, 50)}      `)
    if (['done', 'error', 'cancelled'].includes(x.status)) { console.log(); if (x.status !== 'done') throw new Error(x.error ?? x.status); return x.result }
    await new Promise((r) => setTimeout(r, 400))
  }
}

// 1. project + media
const proj = await j('POST', '/projects', { name: 'AI e2e', settings: { width: 1080, height: 1920, fps: 30, platform: 'shorts' } })
const fd = new FormData()
fd.append('file', new Blob([readFileSync(file)], { type: 'video/mp4' }), basename(file))
const up = await (await fetch(API + '/media', { method: 'POST', body: fd })).json()
const m = up.media[0]
console.log('uploaded', m.id, `${m.width}x${m.height}`, m.duration)

const clip = {
  id: 'clp_main', trackId: 'v2', type: 'video', name: 'talk', mediaId: m.id, start: 0, duration: Math.min(5, m.duration), in: 0, speed: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, opacity: 1, crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'cover' },
  grade: { exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, gamma: 1, fade: 0, hue: 0, sharpness: 0, clarity: 0, vignette: 0, glow: 0,
    wheels: { lift: { r: 0, g: 0, b: 0 }, gamma: { r: 0, g: 0, b: 0 }, gain: { r: 0, g: 0, b: 0 } }, curves: { master: [], r: [], g: [], b: [] }, lut: null, preset: null },
  audio: { volume: 1, muted: false, fadeIn: 0, fadeOut: 0, denoise: false, enhanceVoice: false, role: 'voice', duck: false },
  transitionIn: null, transitionOut: null, text: null, background: null, blur: 0, reframe: null, cutout: null, group: null,
}
let project = { ...proj, mediaIds: [m.id], clips: [clip] }
const full = await j('GET', `/projects/${proj.id}`)
project = { ...full.project, mediaIds: [m.id], clips: [clip] }

// 2. analysis jobs
console.log('detect…'); const det = await wait((await j('POST', '/ai/detect', { project, clipId: clip.id })).job)
console.log('  objects:', det.objects.map((o) => `${o.label}(${o.confidence})`).join(', '), '| coverage', det.subject.coverage, '| scenes', det.scenes.length)
console.log('enhance…'); const enh = await wait((await j('POST', '/ai/enhance', { project, clipId: clip.id })).job)
console.log('  ', enh.notes.join('\n   '), '\n   grade', JSON.stringify(enh.grade))
console.log('silence…'); const sil = await wait((await j('POST', '/ai/silence', { project, minSilence: 0.4, thresholdDb: -35 })).job)
console.log('  ', sil.count, 'ranges', sil.totalSeconds, 's')
console.log('reframe…'); const rf = await wait((await j('POST', '/ai/reframe', { project, clipId: clip.id })).job)
console.log('  keyframes', rf.reframe.keyframes.length, 'coverage', rf.coverage)
console.log('bg removal…'); const bg = await wait((await j('POST', '/ai/remove-background', { project, clipId: clip.id })).job)
console.log('  cutout', JSON.stringify(bg.cutout))

// 3. assemble: reframed + cutout subject over a gradient background, graded by auto-enhance
project.clips = [
  { ...clip, reframe: rf.reframe, cutout: bg.cutout, grade: { ...clip.grade, ...enh.grade } },
  { ...clip, id: 'clp_bg', trackId: 'v1', type: 'background', name: 'bg', mediaId: null, background: { kind: 'gradient', from: '#ff0066', to: '#3300ff', angle: 160 }, audio: { ...clip.audio, muted: true } },
]
project.tracks = project.tracks.map((t) => t)
writeFileSync(resolve(outDir, 'project.json'), JSON.stringify(project, null, 1))

// 4. export
const rec = await j('POST', `/projects/${proj.id}/export`, { project, options: { preset: 'shorts', width: 540, height: 960, fps: 30, codec: 'h264', container: 'mp4', videoBitrate: 0, crf: 22, audioBitrate: 160, burnCaptions: true, range: null } })
const done = await wait({ id: rec.id, label: 'export' }).catch((e) => { throw e })
const list = await j('GET', '/exports')
const ex = list.find((e) => e.id === rec.id)
console.log('export', ex.status, ex.url, ex.size)
writeFileSync(resolve(outDir, 'export-url.txt'), ex.url)
void done
