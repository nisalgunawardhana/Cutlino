// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Apps opened from the Dock or Finder get a very short PATH, so Claude Code, Codex and Node would not be found.
 * Ask the user's own shell for theirs, and add the usual install folders.
 */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const fromShell = () => new Promise((res) => {
  execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"'], { timeout: 5000 }, (_e, out) => res(/__PATH__(.*)__PATH__/.exec(out ?? '')?.[1] ?? ''))
})

export async function fullPath() {
  if (process.platform === 'win32') return process.env.PATH
  const extra = [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  return [...new Set([...(await fromShell()).split(delimiter), ...(process.env.PATH ?? '').split(delimiter), ...extra])].filter(Boolean).join(delimiter)
}
