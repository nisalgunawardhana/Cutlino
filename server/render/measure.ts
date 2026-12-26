// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Measures how libass really draws caption lines, so rounded background boxes can hug the text exactly.
 *
 * One ffmpeg run renders every distinct caption line (plus tall reference glyphs) as a white-on-black frame using the
 * SAME style, font, weight, letter-spacing and Sinhala font runs as the final export; the ink bounding box of each frame
 * is the line's width. This is exact for any font (including variable fonts and Sinhala shaping) without a font parser.
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Project } from '../../shared/types'
import { FFMPEG } from '../ffmpeg'
import { captionProbe, type AssOptions, type CaptionMeasure } from './ass'

export async function measureCaptions(project: Project, o: AssOptions, workDir: string, signal?: AbortSignal): Promise<CaptionMeasure | undefined> {
  const probe = captionProbe(project, o)
  if (!probe) return undefined
  const { w, h } = probe.canvas
  const n = probe.texts.length
  writeFileSync(resolve(workDir, 'probe.ass'), probe.ass)
  const child = spawn(FFMPEG, ['-hide_banner', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:r=1:d=${n + 1}`,
    '-vf', 'ass=filename=probe.ass:fontsdir=fonts,format=gray', '-frames:v', String(n), '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { cwd: workDir, stdio: ['ignore', 'pipe', 'pipe'] })
  const abort = () => child.kill('SIGKILL')
  signal?.addEventListener('abort', abort, { once: true })
  let stderr = ''
  child.stderr.on('data', (d) => { stderr += d })
  const frameSize = w * h
  const boxes: ({ l: number; r: number; t: number; b: number } | null)[] = []
  let buf: Buffer = Buffer.alloc(0)
  const ax = w / 2, ay = Math.round(h * 0.72)
  const scan = (f: Buffer) => {
    let l = w, r = -1, t = h, b = -1
    for (let y = 0; y < h; y++) {
      const row = y * w
      for (let x = 0; x < w; x++) if (f[row + x] > 48) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
    }
    return r < 0 ? null : { l: l - ax, r: r + 1 - ax, t: t - ay, b: b + 1 - ay }
  }
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
      while (buf.length >= frameSize) { boxes.push(scan(buf.subarray(0, frameSize))); buf = buf.subarray(frameSize) }
    }
    await new Promise<void>((res) => (child.exitCode !== null ? res() : child.on('close', () => res())))
  } finally { signal?.removeEventListener('abort', abort); if (child.exitCode === null) child.kill('SIGKILL') }
  if (boxes.length < n || !boxes[0]) {
    console.warn('[caption measure] probe failed, using estimated box widths:', stderr.slice(-200))
    return undefined
  }
  const dflt = { t: boxes[0].t, b: boxes[0].b }
  const lines = new Map<string, { l: number; r: number }>()
  probe.texts.slice(2).forEach((text, i) => { const bx = boxes[i + 2]; if (bx) lines.set(text, { l: bx.l, r: bx.r }) })
  return { lines, v: { latin: dflt, si: boxes[1] ? { t: boxes[1].t, b: boxes[1].b } : dflt } }
}
