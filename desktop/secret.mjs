// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * A random secret that locks the saved API keys. It is stored encrypted by the computer's own protection
 * (Keychain on macOS, DPAPI on Windows), so a copied settings file cannot be read elsewhere.
 */
import { safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function keySecret(dir) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return ''
    const file = join(dir, 'secret.bin')
    if (existsSync(file)) {
      try { return safeStorage.decryptString(readFileSync(file)) } catch { /* cannot be opened any more: make a new one */ }
    }
    const secret = randomBytes(32).toString('base64')
    writeFileSync(file, safeStorage.encryptString(secret), { mode: 0o600 })
    return secret
  } catch { return '' }
}
