// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Synthesises the built-in sound-effect library with FFmpeg and registers it as media (idempotent). */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { MediaAsset } from '../shared/types'
import { SFX, sfxIdOf } from '../shared/sfx'
import { FFMPEG, run } from './ffmpeg'
import { ingestFile } from './media'
import { media } from './store'

const R = 44100
// Each entry is a lavfi source + filters producing a mono signal; it is converted to 16-bit stereo WAV below.
const NOISE = '(random(0)*2-1)'
const RECIPES: Record<string, string> = {
  whoosh: `anoisesrc=d=0.9:c=pink:r=${R}:a=1,highpass=f=300,lowpass=f=6000,afade=t=in:d=0.45:curve=qsin,afade=t=out:st=0.45:d=0.45:curve=qsin`,
  swipe: `anoisesrc=d=0.4:c=white:r=${R}:a=0.8,highpass=f=1200,lowpass=f=9000,afade=t=in:d=0.15:curve=qsin,afade=t=out:st=0.15:d=0.25:curve=qsin`,
  pop: `aevalsrc='sin(2*PI*(1500-4200*t)*t)*exp(-26*t)':d=0.2:s=${R}`,
  click: `anoisesrc=d=0.06:c=white:r=${R}:a=0.9,highpass=f=2500,afade=t=out:d=0.06`,
  impact: `aevalsrc='sin(2*PI*(80-45*t)*t)*exp(-4.5*t)+${NOISE}*exp(-38*t)*0.55':d=1.4:s=${R}`,
  riser: `aevalsrc='(sin(2*PI*(180+1100*t)*t)*0.35+${NOISE}*0.25)*pow(t/1.8,2)':d=1.8:s=${R},afade=t=out:st=1.74:d=0.06`,
  ding: `aevalsrc='(sin(2*PI*1318*t)+0.5*sin(2*PI*2637*t)+0.25*sin(2*PI*3951*t))*exp(-5*t)*0.45':d=1.3:s=${R}`,
  glitch: `aevalsrc='${NOISE}*mod(floor(t*46),2)*exp(-7*t)':d=0.35:s=${R},highpass=f=400`,
}

let inflight: Promise<MediaAsset[]> | null = null

/** Returns the SFX media records, synthesising + ingesting any that are missing. */
export function ensureSfxLibrary(): Promise<MediaAsset[]> {
  inflight ??= build().finally(() => { inflight = null })
  return inflight
}

async function build(): Promise<MediaAsset[]> {
  const have = new Map<string, MediaAsset>()
  for (const m of media.list()) { const id = sfxIdOf(m); if (id && !have.has(id)) have.set(id, m) }
  const tmp = mkdtempSync(resolve(tmpdir(), 'virello-sfx-'))
  try {
    for (const def of SFX) {
      if (have.has(def.id)) continue
      const recipe = RECIPES[def.id]
      if (!recipe) continue
      const wav = resolve(tmp, `sfx-${def.id}.wav`)
      // alimiter normalises the peak so every effect sits at a similar level; per-effect gain is applied on the timeline
      const r = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', recipe, '-af', 'alimiter=limit=0.89:level=false,aformat=sample_fmts=s16:channel_layouts=stereo', '-ar', String(R), '-c:a', 'pcm_s16le', wav])
      if (r.code !== 0) throw new Error(`Could not synthesise "${def.id}": ${r.stderr.slice(-300)}`)
      const m = await ingestFile(wav, `sfx-${def.id}.wav`, 'audio/wav', { meta: { sfx: def.id } })
      have.set(def.id, media.update(m.id, { folder: 'Sound effects' }) ?? m)
    }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
  return SFX.map((d) => have.get(d.id)).filter((m): m is MediaAsset => !!m)
}
