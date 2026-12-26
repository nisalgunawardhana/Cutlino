// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** What differs when the server runs inside the installed Mac or Windows app (started by desktop/main.mjs). */
import { realpathSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { DATA_DIR, ROOT } from './config'

/** The app's own program; empty when running with `npm run dev` or `npm start`. */
export const DESKTOP_EXE = process.env.VIRELLO_DESKTOP_EXE ?? ''

/** How an outside app (Claude Desktop, Claude Code, Codex) starts our MCP server. */
export function mcpLaunch(): { command: string; args: string[]; env: Record<string, string> } {
  const env: Record<string, string> = process.env.PORT ? { PORT: process.env.PORT } : {}
  // the installed app has no Node or tsx: its own program runs the built file as plain Node
  if (DESKTOP_EXE) return { command: DESKTOP_EXE, args: [resolve(ROOT, 'dist-server', 'mcp.mjs')], env: { ...env, ELECTRON_RUN_AS_NODE: '1', VIRELLO_DATA_DIR: DATA_DIR } }
  // prefer the `node` on PATH that points at this one: it survives upgrades (Homebrew moves the real folder each time)
  const node = (process.env.PATH ?? '').split(delimiter).map((d) => join(d, process.platform === 'win32' ? 'node.exe' : 'node'))
    .find((f) => { try { return realpathSync(f) === process.execPath } catch { return false } }) ?? process.execPath
  return { command: node, args: [resolve(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'), resolve(ROOT, 'server', 'mcp.ts')], env }
}

/** Needed when process.execPath is used to run a script: inside the app it is not plain Node by itself. */
export const nodeScriptEnv: Record<string, string> = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}
