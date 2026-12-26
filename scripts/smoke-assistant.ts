// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Runs the REAL assistant (Gemini) against a synthetic project and checks that its answers parse and apply.
// Sends only a generated test pattern + fake transcript — no user media. Needs GEMINI_API_KEY in .env.
// Usage: tsx --env-file=.env scripts/smoke-assistant.ts <outdir>   (VIRELLO_DATA_DIR=<scratch dir> recommended)
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { FFMPEG, run } from '../server/ffmpeg'
import { ingestFile } from '../server/media'
import { runAssistant } from '../server/ai/assistant'
import { ensureSfxLibrary } from '../server/sfx'
import { applyCommand, describeCommand, dryRun, isJobCommand } from '../shared/commands'
import { defaultCaptionStyle } from '../shared/presets'
import { emptyProject, type Cue } from '../shared/types'

const out = resolve(process.argv[2] ?? '/tmp/virello-assistant'); mkdirSync(out, { recursive: true })
const f = resolve(out, 'v.mp4')
const g = await run(FFMPEG, ['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=30', '-f', 'lavfi', '-i', 'sine=f=300:d=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f])
if (g.code) throw new Error(g.stderr)
const vid = await ingestFile(f, 'v.mp4', 'video/mp4')
const ctx = { media: { [vid.id]: vid, ...Object.fromEntries((await ensureSfxLibrary()).map((m) => [m.id, m])) } as Record<string, any> }
const mk = (id: string, t0: number, text: string): Cue => { let t = t0; const words = text.split(' ').map((w) => { const x = { text: w, start: t, end: t + 0.4 }; t += 0.5; return x }); return { id, start: t0, end: t - 0.1, text, words } }
let p = emptyProject('Assistant smoke', { width: 1920, height: 1080 })
p = applyCommand(p, { action: 'add_media_clip', mediaId: vid.id }, ctx)
p = { ...p, captions: { language: 'en', provider: 'test', visible: true, style: defaultCaptionStyle(), wordTiming: 'word', cues: [mk('q1', 0, 'So um this is a free giveaway'), mk('q2', 6, 'you can win 500 dollars today'), mk('q3', 12, 'uh stop scrolling and watch this')] } }

const REQUESTS: [string, string[]][] = [
  ['Make this video suitable for TikTok and keep my face centred', ['make_vertical', 'auto_reframe']],
  ['Remove the ums and uhs from the video', ['remove_fillers']],
  ['Add a hook at the start that says STOP scrolling!', ['add_hook']],
  ['Add a soft dark gradient at the bottom so the captions are easy to read', ['add_layer']],
  ['Highlight the keywords in yellow and add emoji to the captions', ['highlight_keywords', 'add_emojis']],
  ['Make the caption background pink with round corners', ['set_caption_style']],
  ['Clean up the voice, there is background noise', ['set_audio']],
  ['Turn this into a viral short with a hook and sound effects', ['apply_style_pack', 'add_hook']],
]
let ok = 0, quota = 0
for (const [i, [req, expect]] of REQUESTS.entries()) {
  try {
    const r = await runAssistant({ message: req, project: p, selection: [], playhead: 0, history: [] })
    const actions = r.commands.map((c) => c.action)
    const hit = expect.some((a) => actions.includes(a as never))
    const applied = dryRun(p, r.commands.filter((c) => !isJobCommand(c)), { media: ctx.media })
    console.log(`\n${hit && !r.rejected.length && !applied.errors.some(Boolean) ? '✓' : '✗'} ${req}\n  → ${r.message}\n  commands: ${actions.join(', ') || '(none)'}${r.rejected.length ? `\n  REJECTED: ${r.rejected.join(' | ')}` : ''}${applied.errors.some(Boolean) ? `\n  APPLY ERRORS: ${applied.errors.filter(Boolean).join(' | ')}` : ''}`)
    for (const c of r.commands) console.log(`    · ${describeCommand(c, p)}`)
    if (hit && !r.rejected.length && !applied.errors.some(Boolean)) ok++
  } catch (e) {
    const m = (e as Error).message
    console.log(`\n✗ ${req}\n  ${m.slice(0, 220)}`)
    if (/429|quota|RESOURCE_EXHAUSTED/i.test(m)) { quota++; if (i === 0) { console.log('\nGemini quota is exhausted — stopping early.'); break } }
  }
}
console.log(`\n${ok}/${REQUESTS.length} requests produced valid, applicable commands${quota ? ` (${quota} hit the Gemini quota)` : ''}`)
process.exit(ok === REQUESTS.length ? 0 : 1)
