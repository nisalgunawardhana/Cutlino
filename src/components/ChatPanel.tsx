// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { dryRun, describeCommand, isJobCommand } from '@shared/commands'
import { api, type AgentStatus, type ChatProvider, type Health } from '../api'
import { useEditor } from '../store/editor'
import { useChat, type ChatMsg } from '../store/chat'
import { ensureSfx, runJobCommand } from '../lib/aiJobs'
import * as Ic from './icons'
import logo from '../assets/logo.png'

const PROVIDERS: { id: ChatProvider; name: string; by: string }[] = [
  { id: 'gemini', name: 'Cutlino', by: 'Gemini key' },
  { id: 'claude', name: 'Claude', by: 'Your account' },
  { id: 'codex', name: 'ChatGPT', by: 'Your account' },
]
const nameOf = (id: ChatProvider) => PROVIDERS.find((p) => p.id === id)!.name

/** The provider's own icon when this computer has it, otherwise its initial. */
const Logo: React.FC<{ id: ChatProvider; size?: number }> = ({ id, size = 28 }) => {
  const [missing, setMissing] = useState(false)
  return (
    <span className={`ai-logo ${id}`} style={{ width: size, height: size, fontSize: size * 0.48 }} aria-hidden>
      {id === 'gemini' ? <img src={logo} alt="" /> : missing ? nameOf(id)[0] : <img src={`/api/ai/agents/${id}/logo`} alt="" onError={() => setMissing(true)} />}
    </span>
  )
}

type State = 'ready' | 'off' | 'missing' | 'checking'
function stateOf(id: ChatProvider, health: Health | null, agents: AgentStatus[] | null): State {
  if (id === 'gemini') return !health ? 'checking' : health.features.gemini ? 'ready' : 'off'
  const a = agents?.find((x) => x.id === id)
  return !a ? 'checking' : !a.installed ? 'missing' : a.signedIn ? 'ready' : 'off'
}

/** The AI chat on the right side of the editor. */
export const ChatPanel: React.FC = () => {
  const [health, setHealth] = useState<Health | null>(null)
  const [agents, setAgents] = useState<AgentStatus[] | null>(null)
  const [apps, setApps] = useState(false)
  const provider = useChat((s) => s.provider)
  const refresh = useCallback(() => { api.ai.agents().then(setAgents).catch(() => {}) }, [])
  useEffect(() => { api.health().then(setHealth).catch(() => {}); refresh() }, [refresh])
  return (
    <>
      <div className="panel-head">
        <h2>{apps ? 'Connect apps' : 'AI chat'}</h2>
        {apps ? <button className="btn ghost sm" onClick={() => setApps(false)}>← Chat</button> : <>
          <button className="btn ghost sm" title="Use Claude Desktop, Claude Code or Codex to edit this editor’s projects" onClick={() => setApps(true)}>Connect apps</button>
          <button className="btn ghost sm" title="Start a new chat" onClick={() => useChat.getState().clear()}>New</button>
        </>}
        <button className="btn ghost sm" title="Close the chat" onClick={() => useChat.getState().setOpen(false)}>✕</button>
      </div>
      {!apps && <div className="ai-switch" role="radiogroup" aria-label="Who answers">
        {PROVIDERS.map((p) => {
          const st = stateOf(p.id, health, agents)
          return (
            <button key={p.id} role="radio" aria-checked={provider === p.id} className={provider === p.id ? 'active' : ''} onClick={() => useChat.getState().setProvider(p.id)}>
              <Logo id={p.id} />
              <b>{p.name}</b>
              <small><i className={`dot ${st}`} />{st === 'ready' ? p.by : st === 'checking' ? 'Checking…' : st === 'missing' ? 'Not installed' : p.id === 'gemini' ? 'Needs key' : 'Sign in'}</small>
            </button>
          )
        })}
      </div>}
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column' }}>
        {apps ? <ConnectApps /> : <Assistant health={health} agents={agents} refresh={refresh} onApps={() => setApps(true)} />}
      </div>
    </>
  )
}

/** Shown only when the chosen assistant cannot answer yet: what is missing and how to fix it. */
const Connection: React.FC<{ provider: ChatProvider; health: Health | null; agents: AgentStatus[] | null; refresh: () => void }> = ({ provider, health, agents, refresh }) => {
  const [waiting, setWaiting] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const state = stateOf(provider, health, agents)
  useEffect(() => { setWaiting(false); setUrl(null) }, [provider])
  useEffect(() => {
    if (!waiting || state === 'ready') return
    const t = window.setInterval(refresh, 3000)
    return () => window.clearInterval(t)
  }, [waiting, state, refresh])
  if (state === 'ready' || state === 'checking') return null

  if (provider === 'gemini') return (
    <div className="ai-connect">
      <Logo id="gemini" size={44} />
      <h3>Add a Gemini key</h3>
      <p>Add a Gemini key in <b>Settings</b> (top bar). Or choose Claude or ChatGPT above, which need no key.</p>
    </div>
  )
  const name = nameOf(provider)
  const tool = provider === 'claude' ? 'Claude Code' : 'Codex'
  const signIn = async () => {
    try { const r = await api.ai.agentLogin(provider); setUrl(r.url); setWaiting(true) } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
  }
  return (
    <div className="ai-connect">
      <Logo id={provider} size={44} />
      <h3>Connect {name}</h3>
      {state === 'missing' ? <>
        <p>Install {tool} on this computer (the app{provider === 'claude' ? '' : ', the command line tool'} or the VS Code extension), then check again.</p>
        <button className="btn primary" onClick={refresh}>Check again</button>
      </> : <>
        <p>Use your own {name} account. No API key needed. This editor never sees your password.</p>
        <button className="btn primary" onClick={signIn}>{waiting ? 'Open sign-in again' : `Sign in with ${name}`}</button>
        {waiting && <p><span className="spin" /> Finish signing in in your browser.{url && <> <a href={url} target="_blank" rel="noreferrer">Open the page</a></>}</p>}
      </>}
    </div>
  )
}

/** How to let other AI apps edit projects through this editor's MCP server. */
const ConnectApps: React.FC = () => {
  const [cfg, setCfg] = useState<Awaited<ReturnType<typeof api.ai.mcpConfig>> | null>(null)
  const [open, setOpen] = useState<string>('desktop')
  useEffect(() => { api.ai.mcpConfig().then(setCfg).catch(() => {}) }, [])
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useEditor.getState().toast('success', 'Copied'), () => useEditor.getState().toast('error', 'Could not copy'))
  if (!cfg) return <div className="faint">Loading…</div>
  const apps = [
    { id: 'desktop', logo: 'claude' as const, name: 'Claude Desktop', hint: 'The Claude app on your computer', text: cfg.claudeDesktop, copy: 'Copy settings', steps: [
      <>Open <b>Settings → Developer → Edit Config</b>. The file is <span className="kbd">{cfg.claudeDesktopFile}</span>.</>,
      <>Paste this. If the file already has <span className="kbd">mcpServers</span>, add only the <span className="kbd">cutlino</span> part inside it.</>,
      <>Quit and reopen Claude Desktop, then ask: “list my Cutlino projects”.</>,
    ] },
    { id: 'code', logo: 'claude' as const, name: 'Claude Code', hint: 'In your terminal', text: cfg.claudeCode, copy: 'Copy command', steps: [<>Run this once in a terminal, then start Claude Code.</>] },
    { id: 'codex', logo: 'codex' as const, name: 'Codex', hint: 'ChatGPT’s coding app', text: cfg.codex, copy: 'Copy command', steps: [<>Run this once in a terminal, then start Codex.</>] },
  ]
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="faint" style={{ fontSize: 11.5 }}>Edit your projects from another AI app. Keep this editor running; changes appear here and you can undo them.</div>
      {apps.map((a) => (
        <section key={a.id} className={`tool-card fold ${open === a.id ? 'open' : ''}`}>
          <header>
            <button className="fold-head" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? '' : a.id)}>
              <Logo id={a.logo} size={30} />
              <span className="fold-title"><b>{a.name}</b><small>{a.hint}</small></span>
              <span className="fold-arrow">›</span>
            </button>
          </header>
          <div className="col ai-steps" style={{ gap: 8 }} hidden={open !== a.id}>
            <ol>{a.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
            <pre>{a.text}</pre>
            <button className="btn primary sm" onClick={() => copy(a.text)}>{a.copy}</button>
          </div>
        </section>
      ))}
    </div>
  )
}

// ───────────────────────── Chat ─────────────────────────
/** [what the button says, what is asked] */
const SUGGESTIONS: [string, string][] = [
  ['Make it a TikTok', 'Make this video suitable for TikTok'],
  ['Cinematic colours', 'Make the colors more cinematic'],
  ['Sinhala captions', 'Generate Sinhala captions'],
  ['Cut the silences', 'Remove unnecessary silent sections'],
  ['Office background', 'Remove the background and add a professional office background'],
  ['Podcast style', 'Create a professional podcast-style video'],
  ['Keep me centred', 'Make the speaker stay in the center'],
]
const Assistant: React.FC<{ health: Health | null; agents: AgentStatus[] | null; refresh: () => void; onApps: () => void }> = ({ health, agents, refresh, onApps }) => {
  const ready = stateOf(useChat((s) => s.provider), health, agents) === 'ready'
  const { msgs, busy, provider } = useChat()
  const [input, setInput] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, busy])
  useEffect(() => () => { useEditor.setState({ ghost: null }) }, [])

  const send = (text: string) => { if (text.trim() && !useChat.getState().busy) { setInput(''); void useChat.getState().send(text.trim()) } }
  const setStatus = (i: number, patch: Partial<ChatMsg>) => useChat.getState().patch(i, patch)

  const preview = (i: number) => {
    const s = useEditor.getState()
    if (s.ghost) { useEditor.setState({ ghost: null }); return }
    const cmds = msgs[i].commands!.filter((c) => !isJobCommand(c))
    useEditor.setState({ ghost: dryRun(s.project!, cmds, s.ctx()).project })
  }
  const apply = async (i: number) => {
    const s = useEditor.getState()
    useEditor.setState({ ghost: null })
    const cmds = msgs[i].commands!
    setStatus(i, { status: 'running', results: [] })
    await ensureSfx().catch(() => {}) // sound-effect commands need the built-in library loaded
    const pure = cmds.filter((c) => !isJobCommand(c))
    const res = s.dispatchMany(pure)
    const results = [`Applied ${res.applied} edit${res.applied === 1 ? '' : 's'}${res.errors.length ? ` (${res.errors.length} skipped)` : ''} — Undo reverts them together.`]
    setStatus(i, { results: [...results] })
    for (const c of cmds.filter(isJobCommand)) {
      try { results.push(`✓ ${await runJobCommand(c)}`) } catch (e) { results.push(`✗ ${describeCommand(c, useEditor.getState().project!)}: ${(e as Error).message}`) }
      setStatus(i, { results: [...results] })
    }
    setStatus(i, { status: 'applied', results })
  }

  return (
    <div className="chat" style={{ flex: 1 }}>
      <Connection provider={provider} health={health} agents={agents} refresh={refresh} />
      {msgs.length === 0 && ready && (
        <div className="ai-empty">
          <Logo id={provider} size={44} />
          <h3>What should we edit?</h3>
          <p>{nameOf(provider)} sees your timeline, a few frames and the transcript. You preview every change before applying it, and can undo it.</p>
          <div className="ai-ideas">{SUGGESTIONS.map(([short, full]) => <button key={short} title={full} onClick={() => send(full)}>{short}</button>)}</div>
          <button className="link" onClick={onApps}>Connect Claude Desktop or Codex →</button>
        </div>
      )}
      {msgs.map((m, i) => (
        <div key={i} className={`ai-row ${m.role}`}>
          {m.role === 'ai' && <Logo id={m.by ?? 'gemini'} size={22} />}
          <div className={`bubble ${m.role}`}>
          {m.text}
          {m.commands && m.commands.length > 0 && (
            <>
              <ul className="cmd-list">{m.commands.map((c, k) => <li key={k} className={isJobCommand(c) ? 'job' : ''}><span>{isJobCommand(c) ? '⏳' : '•'}</span><span>{describeCommand(c, useEditor.getState().project!)}</span></li>)}</ul>
              {m.rejected && m.rejected.length > 0 && <ul className="cmd-list">{m.rejected.map((r, k) => <li key={k} className="bad">✗ Skipped: {r}</li>)}</ul>}
              {m.status === 'pending' && <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm primary" onClick={() => apply(i)}><Ic.Check size={12} />Apply</button>
                <button className="btn sm" onClick={() => preview(i)}>Preview</button>
                <button className="btn sm ghost" onClick={() => { useEditor.setState({ ghost: null }); setStatus(i, { status: 'dismissed' }) }}>Dismiss</button>
              </div>}
              {m.status === 'running' && <div className="faint" style={{ marginTop: 6 }}>Working…</div>}
              {m.results?.map((r, k) => <div key={k} style={{ fontSize: 11.5, marginTop: 4, color: r.startsWith('✗') ? 'var(--err)' : 'var(--text-2)' }}>{r}</div>)}
              {m.status === 'dismissed' && <div className="faint" style={{ marginTop: 6 }}>Dismissed</div>}
            </>
          )}
          {m.rejected && m.rejected.length > 0 && !m.commands?.length && <ul className="cmd-list">{m.rejected.map((r, k) => <li key={k} className="bad">✗ Skipped: {r}</li>)}</ul>}
          </div>
        </div>
      ))}
      {busy && <div className="ai-row ai"><Logo id={provider} size={22} /><div className="bubble ai"><span className="ai-dots"><i /><i /><i /></span></div></div>}
      <div ref={end} />
      <div style={{ flex: 1 }} />
      <div className="ai-composer">
        <textarea rows={2} aria-label="Message" placeholder={ready ? `Ask ${nameOf(provider)} to edit your video…` : 'Connect an assistant to start'} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (ready) send(input) } }} />
        <button title="Send (Enter)" aria-label="Send" disabled={!ready || busy || !input.trim()} onClick={() => send(input)}>↑</button>
      </div>
    </div>
  )
}
