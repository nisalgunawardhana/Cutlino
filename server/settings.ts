// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * API keys typed into the app. Kept in settings.json inside the data folder (readable by this user only) and put
 * into the environment, where the rest of the server already looks. A key saved here wins over one in .env.
 * The installed app passes a secret (desktop/secret.mjs) and the file is then encrypted with it.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DATA_DIR } from './config'

export const KEY_NAMES = ['GEMINI_API_KEY', 'OPENAI_API_KEY'] as const
export type KeyName = (typeof KEY_NAMES)[number]

const file = resolve(DATA_DIR, 'settings.json')
const fromEnvFile = Object.fromEntries(KEY_NAMES.map((k) => [k, process.env[k]]))
const secret = process.env.VIRELLO_KEY_SECRET ? createHash('sha256').update(process.env.VIRELLO_KEY_SECRET).digest() : null
delete process.env.VIRELLO_KEY_SECRET // programs started later do not need it

function seal(text: string): string {
  if (!secret) return text
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', secret, iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return JSON.stringify({ sealed: Buffer.concat([iv, c.getAuthTag(), data]).toString('base64') })
}
function open(text: string): Partial<Record<KeyName, string>> {
  const json = JSON.parse(text) as { sealed?: string }
  if (!json.sealed) return json as Partial<Record<KeyName, string>>
  const raw = Buffer.from(json.sealed, 'base64'), d = createDecipheriv('aes-256-gcm', secret!, raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'))
}
const read = (): Partial<Record<KeyName, string>> => { try { return existsSync(file) ? open(readFileSync(file, 'utf8')) : {} } catch { return {} } }

function apply(saved: Partial<Record<KeyName, string>>) {
  for (const k of KEY_NAMES) {
    const value = saved[k] || fromEnvFile[k]
    if (value) process.env[k] = value
    else delete process.env[k]
  }
}

export const loadSettings = () => apply(read())

/** Only the last four characters ever leave the server. */
export function keyStatus() {
  const saved = read()
  return KEY_NAMES.map((name) => {
    const value = process.env[name]
    return { name, set: !!value, ends: value ? value.slice(-4) : '', source: saved[name] ? 'app' as const : value ? 'env' as const : null }
  })
}

/** An empty string removes the saved key. */
export function saveKeys(patch: Partial<Record<KeyName, string>>) {
  const saved = read()
  for (const k of KEY_NAMES) {
    const v = patch[k]?.trim()
    if (v === undefined) continue
    if (v) saved[k] = v
    else delete saved[k]
  }
  writeFileSync(file, seal(JSON.stringify(saved, null, 2)), { mode: 0o600 })
  try { chmodSync(file, 0o600) } catch { /* Windows has no such permission bits */ }
  apply(saved)
}
