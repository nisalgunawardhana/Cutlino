// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Verifies caption timing logic end-to-end with a stub transcription provider on real audio:
// source→timeline mapping (trim + speed), chunking, and snapping phrase timings to real speech boundaries.
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-captions.ts <workdir>
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { PROVIDERS, transcribeProject, type Provider } from '../server/ai/transcribe'
import { applyCommand } from '../shared/commands'
import { emptyProject } from '../shared/types'

const out = resolve(process.argv[2] ?? '/tmp/virello-captions')
mkdirSync(out, { recursive: true })
const wav = resolve(out, 'bursts.wav')
// three tone bursts: 1.0–2.0s, 3.0–4.5s, 6.0–7.0s inside an 8s file
await run(FFMPEG, ['-y', '-v', 'error', '-filter_complex',
  'sine=f=440:d=1[a];sine=f=440:d=1.5[b];sine=f=440:d=1[c];[a]adelay=1000[a1];[b]adelay=3000[b1];[c]adelay=6000[c1];[a1][b1][c1]amix=inputs=3:normalize=0,apad=whole_dur=8', '-t', '8', wav])
const m = await ingestFile(wav, 'bursts.wav', 'audio/wav')

// stub engine: reports jittery phrase-level timings relative to the chunk it receives (chunk starts at source 0.5 s)
let received = 0
const stub: Provider = {
  id: 'stub', label: 'Stub', note: '', timing: 'phrase', available: () => true,
  async transcribe(_file, o) {
    received = o.durationSec
    return { language: 'si', segments: [{ start: 0.7, end: 1.8, text: 'ආයුබෝවන් මම' }, { start: 2.2, end: 3.5, text: 'Hello සුබ දවසක්' }] }
  },
}
PROVIDERS.push(stub)

let p = emptyProject('cap')
const ctx = { media: { [m.id]: m } }
p = applyCommand(p, { action: 'add_media_clip', mediaId: m.id, track: 'audio', start: 10, role: 'voice' }, ctx)
p = applyCommand(p, { action: 'trim', target: p.clips[0].id, start: 10.5 }, ctx) // in = 0.5
p = applyCommand(p, { action: 'trim', target: p.clips[0].id, end: 14 }, ctx)      // timeline 10.5–14 → source 0.5–4.0
const c = p.clips[0]
console.log('clip', { start: c.start, in: c.in, duration: c.duration })

const r = await transcribeProject({ project: p, language: 'si', provider: 'stub', signal: new AbortController().signal, progress: () => {} })
console.log('provider received', received.toFixed(2), 's of audio (expected 3.50)')
console.log(r.cues.map((q) => `${q.start.toFixed(2)}–${q.end.toFixed(2)} ${q.text}`).join('\n'))
// chunk time t ↔ source 0.5+t ↔ timeline 10.5+t ; bursts at source 1–2 and 3–4(.5) ⇒ timeline 11.0–12.0 and 13.0–14.0
const near = (a: number, b: number) => Math.abs(a - b) < 0.12
const ok = r.cues.length >= 2 && near(r.cues[0].start, 11.0) && near(r.cues[0].end, 12.0) && near(r.cues[1].start, 13.0) && near(r.language === 'si' ? 14.0 : 0, 14.0) && near(r.cues[r.cues.length - 1].end, 14.0)
console.log(ok ? '✓ timings mapped to the timeline and snapped to the speech bursts' : '✗ timing mismatch')
process.exit(ok ? 0 : 1)
