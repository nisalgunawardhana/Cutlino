// Usage: node --env-file=.env --import tsx scripts/make-srt.mts <video> <out.srt> [en|si|mixed|auto]
// Transcribes a video's audio with the configured provider and writes an SRT. The source file is copied, never moved.
import { copyFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { ingestFile } from '../server/media'
import { transcribeProject } from '../server/ai/transcribe'
import { applyCommand } from '../shared/commands'
import { toSRT } from '../shared/captions'
import { emptyProject } from '../shared/types'
import { TMP_DIR } from '../server/config'

const [video, out, lang = 'mixed'] = process.argv.slice(2)
const tmp = resolve(TMP_DIR, `src_${basename(video)}`)
copyFileSync(video, tmp)
const m = await ingestFile(tmp, basename(video), 'video/mp4')
let p = emptyProject('srt')
p = applyCommand(p, { action: 'add_media_clip', mediaId: m.id }, { media: { [m.id]: m } })
const r = await transcribeProject({ project: p, language: lang, provider: 'gemini', signal: new AbortController().signal, progress: (x, msg) => process.stderr.write(`\r${Math.round(x * 100)}% ${msg ?? ''}   `) })
writeFileSync(out, toSRT(r.cues) )
console.error(`\n${r.cues.length} cues, language=${r.language}`)
process.exit(0)
