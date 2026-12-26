// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Sizes the heavy work to the computer it runs on, so the same build is usable on an 8 GB laptop and a workstation. */
import { availableParallelism, constants, setPriority, totalmem } from 'node:os'

const fromEnv = (name: string) => { const v = Number(process.env[name]); return Number.isFinite(v) && v >= 1 ? Math.floor(v) : null }

export const CORES = availableParallelism()
export const MEMORY_GB = totalmem() / 1024 ** 3

/** CPU threads for one heavy task: one or two cores stay free so the editor and the rest of the PC keep responding. */
export const threads = () => fromEnv('VIRELLO_THREADS') ?? Math.max(1, CORES - (CORES > 4 ? 2 : 1))

/**
 * How many picture pieces one FFmpeg process may open at once. FFmpeg holds a decoder and queued frames for every
 * input, so memory grows with this number (measured: about 105 MB each at 720p, 200 MB at 1080p).
 */
export function maxClipsPerPass(width: number, height: number, memoryGb = MEMORY_GB): number {
  const forced = fromEnv('VIRELLO_MAX_CLIPS_PER_PASS')
  if (forced) return forced
  const perClipMb = 110 * Math.max(0.5, (width * height) / (1280 * 720))
  return Math.max(2, Math.min(8, Math.floor((memoryGb * 1024 * 0.1) / perClipMb)))
}

/** Background renders give way to whatever the user is doing. Works on macOS, Windows and Linux. */
export function lowerPriority(pid: number | undefined) {
  if (!pid) return
  try { setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not permitted on this system */ }
}
