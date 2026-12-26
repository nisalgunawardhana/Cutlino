/**
 * API keys typed into the app. Kept in settings.json inside the data folder (readable by this user only) and put
 * into the environment, where the rest of the server already looks. A key saved here wins over one in .env.
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DATA_DIR } from './config'

export const KEY_NAMES = ['GEMINI_API_KEY', 'OPENAI_API_KEY'] as const
export type KeyName = (typeof KEY_NAMES)[number]

const file = resolve(DATA_DIR, 'settings.json')
const fromEnvFile = Object.fromEntries(KEY_NAMES.map((k) => [k, process.env[k]]))
const read = (): Partial<Record<KeyName, string>> => { try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {} } catch { return {} } }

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
  writeFileSync(file, JSON.stringify(saved, null, 2), { mode: 0o600 })
  try { chmodSync(file, 0o600) } catch { /* Windows has no such permission bits */ }
  apply(saved)
}
