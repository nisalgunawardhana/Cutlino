// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Lets the chat use the Claude or ChatGPT account already signed in on this computer, through the official
 * Claude Code and Codex command line tools. No API key is read or stored here. The tools run in an empty
 * temporary folder with their own tools switched off: they only answer with text.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { nodeScriptEnv } from '../desktop'
import { HttpError } from '../store'
import type { InlinePart } from './gemini'

export type AgentId = 'claude' | 'codex'
const NAMES: Record<AgentId, string> = { claude: 'Claude Code', codex: 'Codex' }
const win = process.platform === 'win32'
const exe = (n: string) => (win ? `${n}.exe` : n)

const list = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } }

/** How to start the tool: the program and the arguments that come before ours. */
interface Bin { cmd: string; pre: string[] }

export function findAgent(id: AgentId): Bin | null {
  const override = process.env[id === 'claude' ? 'VIRELLO_CLAUDE_BIN' : 'VIRELLO_CODEX_BIN']
  if (override) return existsSync(override) ? { cmd: override, pre: [] } : null
  const home = homedir()
  const dirs = [...(process.env.PATH ?? '').split(delimiter), join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.APPDATA ? [join(process.env.APPDATA, 'npm')] : [])].filter(Boolean)
  for (const d of dirs) {
    const file = join(d, exe(id))
    if (existsSync(file)) return { cmd: file, pre: [] }
    // npm on Windows installs a .cmd wrapper; start what it wraps instead of going through a shell
    if (win && existsSync(join(d, `${id}.cmd`))) {
      const pkg = join(d, 'node_modules', ...(id === 'claude' ? ['@anthropic-ai', 'claude-code', 'bin', 'claude.exe'] : ['@openai', 'codex', 'bin', 'codex.js']))
      if (existsSync(pkg)) return id === 'claude' ? { cmd: pkg, pre: [] } : { cmd: process.execPath, pre: [pkg] }
    }
  }
  // the VS Code / Cursor extensions ship the same tools
  const prefix = id === 'claude' ? 'anthropic.claude-code-' : 'openai.chatgpt-'
  for (const root of ['.vscode', '.vscode-insiders', '.cursor'].map((x) => join(home, x, 'extensions'))) {
    for (const ext of list(root).filter((n) => n.startsWith(prefix)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
      const base = join(root, ext)
      const candidates = id === 'claude'
        ? [join(base, 'resources', 'native-binary', exe('claude'))]
        : list(join(base, 'bin')).sort((a) => (a.includes(process.arch === 'arm64' ? 'aarch64' : 'x86_64') ? -1 : 1)).map((p) => join(base, 'bin', p, exe('codex')))
      const hit = candidates.find(existsSync)
      if (hit) return { cmd: hit, pre: [] }
    }
  }
  const app = '/Applications/Codex.app/Contents/Resources/codex'
  return id === 'codex' && existsSync(app) ? { cmd: app, pre: [] } : null
}

/** The vendor's own icon, read from their extension on this computer: nothing of theirs is copied into this project. */
export function agentLogo(id: AgentId): string | null {
  const [prefix, file] = id === 'claude' ? ['anthropic.claude-code-', 'claude-logo.svg'] : ['openai.chatgpt-', 'blossom-white.svg']
  for (const root of ['.vscode', '.vscode-insiders', '.cursor'].map((x) => join(homedir(), x, 'extensions'))) {
    for (const ext of list(root).filter((n) => n.startsWith(prefix)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
      const path = join(root, ext, 'resources', file)
      if (existsSync(path)) return path
    }
  }
  return null
}

/** The child gets no API keys, so it can only use the signed-in account. */
function childEnv(): NodeJS.ProcessEnv {
  const out = { ...process.env }
  for (const k of Object.keys(out)) if (/^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_AGENT_.*|ANTHROPIC_.*|OPENAI_.*|CODEX_API_KEY|CODEX_ACCESS_TOKEN|GEMINI_.*|GOOGLE_API_KEY|VIRELLO_API_TOKEN|VIRELLO_KEY_SECRET)$/.test(k)) delete out[k]
  return Object.assign(out, nodeScriptEnv)
}

const quick = (bin: Bin, args: string[]) => new Promise<{ ok: boolean; out: string }>((res) => {
  execFile(bin.cmd, [...bin.pre, ...args], { env: childEnv(), timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => res({ ok: !err, out: `${stdout}\n${stderr}` }))
})

export interface AgentStatus { id: AgentId; installed: boolean; signedIn: boolean; detail: string }

export async function agentStatus(id: AgentId): Promise<AgentStatus> {
  const bin = findAgent(id)
  if (!bin) return { id, installed: false, signedIn: false, detail: `${NAMES[id]} is not installed on this computer.` }
  if (id === 'claude') {
    const { out } = await quick(bin, ['auth', 'status'])
    let s: { loggedIn?: boolean; subscriptionType?: string; authMethod?: string } = {}
    try { s = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)) } catch { /* older versions print text */ }
    const plan = s.subscriptionType ? ` · ${s.subscriptionType} plan` : ''
    return { id, installed: true, signedIn: !!s.loggedIn, detail: s.loggedIn ? `Signed in${plan}` : 'Not signed in' }
  }
  const { ok, out } = await quick(bin, ['login', 'status'])
  const signedIn = ok && /logged in/i.test(out) && !/not logged in/i.test(out)
  return { id, installed: true, signedIn, detail: signedIn ? (/chatgpt/i.test(out) ? 'Signed in with ChatGPT' : 'Signed in with an API key') : 'Not signed in' }
}

const logins = new Map<AgentId, ReturnType<typeof spawn>>()
/** Starts the tool's own browser sign-in. Returns the link in case the browser does not open by itself. */
export async function agentLogin(id: AgentId): Promise<{ url: string | null }> {
  const bin = findAgent(id)
  if (!bin) throw new HttpError(503, `${NAMES[id]} is not installed on this computer.`)
  logins.get(id)?.kill()
  const child = spawn(bin.cmd, [...bin.pre, ...(id === 'claude' ? ['auth', 'login'] : ['login'])], { env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] })
  logins.set(id, child)
  const timer = setTimeout(() => child.kill(), 5 * 60_000)
  child.on('close', () => { clearTimeout(timer); if (logins.get(id) === child) logins.delete(id) })
  return new Promise((res) => {
    let text = ''
    const done = () => { clearTimeout(wait); res({ url: text.match(/https:\/\/[^\s"']+/)?.[0] ?? null }) }
    const wait = setTimeout(done, 4000)
    const read = (d: Buffer) => { text += d.toString(); if (/https:\/\/\S+\s/.test(text)) done() }
    child.stdout!.on('data', read); child.stderr!.on('data', read)
    child.on('error', done)
  })
}

const probes = new Map<string, Promise<string>>()
const probe = (bin: Bin, args: string[]) => {
  const key = [bin.cmd, ...args].join(' ')
  if (!probes.has(key)) probes.set(key, quick(bin, args).then((r) => r.out))
  return probes.get(key)!
}

function run(bin: Bin, args: string[], cwd: string, input: string, signal?: AbortSignal): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((res, rej) => {
    const child = spawn(bin.cmd, [...bin.pre, ...args], { cwd, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    const stop = (why: string) => { child.kill(); rej(new HttpError(504, why)) }
    const timer = setTimeout(() => stop('The assistant took too long. Try a shorter request.'), 4 * 60_000)
    const abort = () => stop('Cancelled')
    signal?.addEventListener('abort', abort)
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000) })
    child.on('error', (e) => rej(new HttpError(502, e.message)))
    child.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); res({ code, stdout, stderr }) })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

/** Finds the JSON object in a reply that may have a code fence or a sentence around it. */
export function replyJSON(text: string): unknown {
  try { return JSON.parse(text) } catch { /* look inside */ }
  const a = text.indexOf('{'), b = text.lastIndexOf('}')
  if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)) } catch { /* fall through */ } }
  // a plain answer with no commands is still an answer
  return text.trim() ? { message: text.trim().slice(0, 2000), commands: [] } : null
}

export async function agentJSON(id: AgentId, opts: { system: string; prompt: string; parts: InlinePart[]; signal?: AbortSignal }): Promise<unknown> {
  const bin = findAgent(id)
  if (!bin) throw new HttpError(503, `${NAMES[id]} is not installed on this computer.`)
  const dir = mkdtempSync(join(tmpdir(), 'virello-chat-'))
  const system = `${opts.system}\n\nYou have no tools here. Reply with the JSON object only, without a code fence.`
  try {
    return replyJSON(id === 'claude' ? await askClaude(bin, dir, system, opts) : await askCodex(bin, dir, system, opts))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

async function askClaude(bin: Bin, dir: string, system: string, o: { prompt: string; parts: InlinePart[]; signal?: AbortSignal }) {
  const help = await probe(bin, ['--help'])
  const has = (flag: string) => help.includes(flag)
  writeFileSync(join(dir, 'system.txt'), system)
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--system-prompt-file', join(dir, 'system.txt'), '--tools', '',
    ...(has('--strict-mcp-config') ? ['--strict-mcp-config'] : []), ...(has('--safe-mode') ? ['--safe-mode'] : []),
    ...(has('--no-session-persistence') ? ['--no-session-persistence'] : [])]
  const content = [...o.parts.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.mimeType, data: p.data.toString('base64') } })), { type: 'text', text: o.prompt }]
  const r = await run(bin, args, dir, `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`, o.signal)
  const result = r.stdout.split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } }).find((e) => e?.type === 'result')
  if (!result || result.is_error) throw new HttpError(502, `Claude could not answer: ${String(result?.result ?? r.stderr ?? r.stdout).trim().slice(0, 300) || `exit code ${r.code}`}`)
  return String(result.result ?? '')
}

async function askCodex(bin: Bin, dir: string, system: string, o: { prompt: string; parts: InlinePart[]; signal?: AbortSignal }) {
  const help = await probe(bin, ['exec', '--help'])
  const has = (flag: string) => help.includes(flag)
  const known = await probe(bin, ['features', 'list'])
  const off = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin', 'hooks', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation', 'view_image', 'goals', 'tool_suggest']
    .filter((f) => new RegExp(`^${f}\\s`, 'm').test(known))
  const images = o.parts.flatMap((p, i) => { const f = join(dir, `frame${i}.jpg`); writeFileSync(f, p.data); return ['-i', f] })
  const out = join(dir, 'reply.txt')
  const args = ['exec', ...images, '--sandbox', 'read-only', '--skip-git-repo-check', '--color', 'never', '-C', dir, '-o', out,
    ...(has('--ephemeral') ? ['--ephemeral'] : []), ...(has('--ignore-user-config') ? ['--ignore-user-config'] : []), ...(has('--ignore-rules') ? ['--ignore-rules'] : []),
    ...(has('--web-search') ? ['--web-search', 'disabled'] : []), ...off.flatMap((f) => ['--disable', f])]
  const r = await run(bin, args, dir, `${system}\n\n${o.prompt}`, o.signal)
  if (r.code !== 0 || !existsSync(out)) throw new HttpError(502, `ChatGPT could not answer: ${(r.stderr || r.stdout).trim().slice(-300) || `exit code ${r.code}`}`)
  return readFileSync(out, 'utf8')
}
