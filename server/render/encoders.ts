// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Finds a graphics-hardware video encoder that really works on this computer. */
import type { ExportOptions } from '../../shared/types'
import { FFMPEG, run } from '../ffmpeg'

export type HardwareKind = 'videotoolbox' | 'nvenc' | 'qsv' | 'amf'

const CANDIDATES: Partial<Record<NodeJS.Platform, HardwareKind[]>> = {
  darwin: ['videotoolbox'],
  win32: ['nvenc', 'qsv', 'amf'],
  linux: ['nvenc', 'qsv'],
}
const NAME = { h264: 'h264', h265: 'hevc' } as const

/** CRF (lower = better) → the quality setting of each hardware encoder. */
export function hardwareVideoArgs(kind: HardwareKind, o: ExportOptions): string[] {
  const codec = `${NAME[o.codec as 'h264' | 'h265']}_${kind}`
  const rate = o.videoBitrate > 0 ? ['-b:v', `${o.videoBitrate}k`, '-maxrate', `${Math.round(o.videoBitrate * 1.5)}k`, '-bufsize', `${o.videoBitrate * 2}k`] : null
  const quality: Record<HardwareKind, string[]> = {
    videotoolbox: ['-q:v', String(Math.max(30, Math.min(85, Math.round(105 - 2.25 * o.crf))))],
    nvenc: ['-rc', 'vbr', '-cq', String(Math.round(o.crf + 3)), '-b:v', '0'],
    qsv: ['-global_quality', String(Math.round(o.crf + 1))],
    amf: ['-rc', 'cqp', '-qp_i', String(Math.round(o.crf + 1)), '-qp_p', String(Math.round(o.crf + 3))],
  }
  return ['-c:v', codec, ...(rate ?? quality[kind])]
}

const found = new Map<string, Promise<HardwareKind | null>>()

/** Listing an encoder is not enough (the driver or chip may be missing), so a few frames are actually encoded. */
export function hardwareEncoder(codec: ExportOptions['codec']): Promise<HardwareKind | null> {
  if (codec === 'vp9' || codec === 'prores' || process.env.VIRELLO_HARDWARE === 'off') return Promise.resolve(null)
  let hit = found.get(codec)
  if (!hit) {
    hit = (async () => {
      for (const kind of CANDIDATES[process.platform] ?? []) {
        const r = await run(FFMPEG, ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=640x360:r=30:d=0.2', '-pix_fmt', 'yuv420p', '-c:v', `${NAME[codec]}_${kind}`, '-b:v', '2000k', '-f', 'null', '-']).catch(() => null)
        if (r?.code === 0) return kind
      }
      return null
    })()
    found.set(codec, hit)
  }
  return hit
}
