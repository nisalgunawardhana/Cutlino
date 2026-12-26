// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * MCP server (stdio) so Claude Desktop, Claude Code or Codex can edit projects.
 * It talks to the running Cutlino server; the editor picks the changes up by itself.
 * stdout carries the protocol only — never log to it.
 */
import { createInterface } from 'node:readline'
import { PORT, env } from './config'

const BASE = `http://127.0.0.1:${PORT}/api`

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const token = env.apiToken()
  let res: Response
  try {
    res = await fetch(BASE + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  } catch { throw new Error(`Cutlino is not running on port ${PORT}. Start it first (npm run dev, or npm start).`) }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? res.statusText)
  return data
}

const id = { type: 'object', properties: { project_id: { type: 'string' } }, required: ['project_id'] }
const TOOLS = [
  { name: 'list_projects', description: 'List the video projects in Cutlino, newest first.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_editing_guide', description: 'The editing commands Cutlino accepts and how to use them. Read this before apply_edits.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_project', description: 'Timeline, clips, captions, transcript and the ids usable in commands.', inputSchema: id },
  { name: 'get_frames', description: 'A few small still frames from the project’s video clips, to see the footage.', inputSchema: id },
  { name: 'apply_edits', description: 'Apply editing commands to a project and save it. The user can undo them in the editor. Commands listed as job actions in the guide cannot be run from here.', inputSchema: { type: 'object', properties: { project_id: { type: 'string' }, commands: { type: 'array', items: { type: 'object' }, maxItems: 40 } }, required: ['project_id', 'commands'] } },
]

const text = (v: unknown) => [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }]

async function tool(name: string, args: any) {
  const pid = encodeURIComponent(String(args?.project_id ?? ''))
  switch (name) {
    case 'list_projects': return text(((await call('GET', '/projects')) as any[]).map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, clips: p.clipCount, seconds: p.duration })))
    case 'get_editing_guide': return text((await call('GET', '/ai/guide')).guide)
    case 'get_project': return text(await call('GET', `/ai/projects/${pid}/context`))
    case 'get_frames': {
      const frames = (await call('GET', `/ai/projects/${pid}/frames`)) as { mimeType: string; data: string }[]
      return frames.length ? frames.map((f) => ({ type: 'image', ...f })) : text('This project has no video clips.')
    }
    case 'apply_edits': return text(await call('POST', `/ai/projects/${pid}/commands`, { commands: args?.commands }))
    default: throw new Error(`Unknown tool ${name}`)
  }
}

const send = (msg: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)

createInterface({ input: process.stdin }).on('line', async (line) => {
  let m: any
  try { m = JSON.parse(line) } catch { return }
  if (m.id === undefined) return // notifications need no answer
  switch (m.method) {
    case 'initialize': return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'cutlino', version: '1.0.0' }, instructions: 'Edits video projects in Cutlino. Call get_editing_guide, then list_projects and get_project, before apply_edits.' } })
    case 'ping': return send({ id: m.id, result: {} })
    case 'tools/list': return send({ id: m.id, result: { tools: TOOLS } })
    case 'tools/call':
      try { return send({ id: m.id, result: { content: await tool(m.params?.name, m.params?.arguments) } }) }
      catch (e) { return send({ id: m.id, result: { content: text((e as Error).message), isError: true } }) }
    default: return send({ id: m.id, error: { code: -32601, message: 'Method not found' } })
  }
})
