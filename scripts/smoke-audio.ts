// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Verifies the audio clean-up chain with real speech + added noise: RNNoise (arnndn), leveler (dynaudnorm) and master loudness (loudnorm).
// Usage: VIRELLO_DATA_DIR=<dir> tsx scripts/smoke-audio.ts <speech-source.mp4> <outdir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run, runFfmpeg } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { media } from '../server/store'
import { planRender } from '../server/render/build'
import { measureForLoudnorm } from '../server/render/loudness'
import { measureAudio } from '../server/routes/audio'
import { exportPresetFor } from '../shared/formats'
import { applyCommand } from '../shared/commands'
import { emptyProject } from '../shared/types'

const [src, outArg] = process.argv.slice(2)
const out = resolve(outArg ?? '/tmp/virello-audio'); mkdirSync(out, { recursive: true })
const noisy = resolve(out, 'noisy.wav')
// 10 s of real speech at a modest level + pink noise + a 50 Hz hum
const g = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-ss', '2', '-t', '10', '-i', src, '-f', 'lavfi', '-i', 'anoisesrc=d=10:c=pink:a=0.03:r=48000', '-f', 'lavfi', '-i', 'sine=f=50:d=10:r=48000,volume=0.02',
  '-filter_complex', '[0:a]aresample=48000,volume=0.5[s];[s][1:a][2:a]amix=inputs=3:normalize=0,aformat=channel_layouts=mono[o]', '-map', '[o]', noisy])
if (g.code) throw new Error(g.stderr)
const m = await ingestFile(noisy, 'noisy.wav', 'audio/wav')
const ctx = { media: { [m.id]: m } as Record<string, any> }
let base = emptyProject('Audio smoke')
base = applyCommand(base, { action: 'add_media_clip', mediaId: m.id, track: 'audio', role: 'voice' }, ctx)
const work = resolve(out, 'work'); mkdirSync(work, { recursive: true })
const variants: [string, Partial<import('../shared/types').AudioProps>, number | null][] = [
  ['original', {}, null], ['rnnoise-0.6', { voiceClean: 0.6 }, null], ['rnnoise-1.0', { voiceClean: 1 }, null],
  ['rnnoise+leveler+enhance', { voiceClean: 1, leveler: true, enhanceVoice: true }, null], ['full chain, −14 LUFS', { voiceClean: 1, leveler: true, enhanceVoice: true }, -14],
]
let bad = 0
for (const [name, patch, lufs] of variants) {
  const p = applyCommand(base, { action: 'set_audio', target: base.clips[0].id, settings: patch }, ctx)
  const o = { ...exportPresetFor('youtube-hd'), loudness: lufs }
  const loud = await measureForLoudnorm(p, o, work, (id) => media.get(id))
  const plan = planRender(p, o, work, (id) => media.get(id), undefined, { audioOnly: true, loudnormMeasured: loud })
  writeFileSync(resolve(work, 'filters.txt'), plan.filterGraph)
  const f = resolve(out, `${name.replace(/[^a-z0-9.+-]+/gi, '_')}.mp3`)
  const r = await runFfmpeg([...plan.args, f], { cwd: work })
  if (r.code) { bad++; console.log('✗', name, r.stderr.split('\n').slice(-4).join('\n')); continue }
  const a = await measureAudio(f)
  console.log(name.padEnd(26), `LUFS ${String(a.lufs).padStart(6)}  true-peak ${String(a.truePeak).padStart(6)}  noise-floor ${String(a.noiseFloor).padStart(6)} dB`)
}
process.exit(bad ? 1 : 0)
