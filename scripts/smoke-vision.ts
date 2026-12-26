// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { removeBackground } from '../server/vision/bgremove'
import { detectFrames, trackMainSubject } from '../server/vision/detect'
import { FFMPEG, run } from '../server/ffmpeg'
const [src, out, from = '5', span = '3'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
let t0 = Date.now()
const r = await removeBackground({ src, from: +from, span: +span, fps: 30, srcW: 1920, srcH: 1080, hasAudio: true, outDir: out, onProgress: (p, m) => process.stdout.write(`\r${(p * 100).toFixed(0)}% ${m}   `) })
console.log('\nbgremove', r.frames, 'frames in', Date.now() - t0, 'ms')
// composite over a green + purple gradient using the matte for inspection
await run(FFMPEG, ['-y', '-v', 'error', '-ss', '1.5', '-i', src.replace(/^/, ''), '-ss', '1.5', '-i', r.mattePath, '-f', 'lavfi', '-i', 'color=c=0x20c060:s=1920x1080', '-filter_complex', `[0:v]trim=start=${from}:duration=${span},setpts=PTS-STARTPTS[a]`, '-frames:v', '1', resolve(out, 'x.png')])
await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(+from + 1.5), '-i', src, '-ss', '1.5', '-i', r.mattePath, '-f', 'lavfi', '-i', 'color=c=0x20c060:s=1920x1080', '-filter_complex', '[0:v][1:v]alphamerge[fg];[2:v][fg]overlay=shortest=1', '-frames:v', '1', resolve(out, 'composite.png')])
await run(FFMPEG, ['-y', '-v', 'error', '-ss', '1.5', '-i', r.mattePath, '-frames:v', '1', resolve(out, 'matte.png')])
t0 = Date.now()
const det = await detectFrames({ src, from: +from, span: +span, sampleFps: 3, srcW: 1920, srcH: 1080 })
console.log('detect', det.length, 'frames', Date.now() - t0, 'ms', JSON.stringify(det[2]?.boxes.map((b) => [b.label, b.score.toFixed(2), b.x.toFixed(2), b.y.toFixed(2), b.w.toFixed(2), b.h.toFixed(2)])))
console.log(JSON.stringify(trackMainSubject(det, { span: +span }).keyframes.slice(0, 3)))
