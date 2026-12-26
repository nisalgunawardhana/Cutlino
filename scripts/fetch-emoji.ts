// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Downloads the Twemoji PNGs (CC-BY 4.0, https://github.com/jdecked/twemoji) for every emoji Cutlino can show.
// Usage: tsx scripts/fetch-emoji.ts   (idempotent)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ALL_EMOJI, emojiFileName } from '../shared/emoji'

const dir = resolve(import.meta.dirname, '../assets/emoji')
mkdirSync(dir, { recursive: true })
let ok = 0, miss = 0
for (const e of ALL_EMOJI) {
  const name = `${emojiFileName(e)}.png`
  const out = resolve(dir, name)
  if (existsSync(out)) { ok++; continue }
  const res = await fetch(`https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/72x72/${name}`)
  if (!res.ok) { console.log('✗', e, name, res.status); miss++; continue }
  writeFileSync(out, Buffer.from(await res.arrayBuffer())); ok++
}
writeFileSync(resolve(dir, 'LICENSE.txt'), 'Emoji artwork: Twemoji by Twitter, Inc. and other contributors (https://github.com/jdecked/twemoji), licensed CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/).\n')
console.log(`emoji: ${ok} present, ${miss} missing`)
process.exit(miss ? 1 : 0)
