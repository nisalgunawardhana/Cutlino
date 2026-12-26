// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import logo from '../assets/logo.png'
import { useEditor, type Workspace } from '../store/editor'
import { useAutosave, useShortcuts, SHORTCUTS } from '../lib/hooks'
import { Preview } from './Preview'
import { Timeline } from './Timeline'
import { Inspector } from './Inspector'
import { MediaPanel } from './MediaPanel'
import { TextPanel } from './TextPanel'
import { AudioPanel } from './AudioPanel'
import { ExportPanel } from './ExportPanel'
import { ColorPanel } from './ColorPanel'
import { CaptionsPanel } from './CaptionsPanel'
import { AIPanel } from './AIPanel'
import { ChatPanel } from './ChatPanel'
import { useChat } from '../store/chat'
import { useExternalEdits } from '../lib/externalEdits'
import { ViralPanel } from './ViralPanel'
import { LayersPanel } from './LayersPanel'
import { Modal } from './ui'
import { useAutoCutout } from '../lib/autoCutout'
import { useAutoBackdrop } from '../lib/autoBackdrop'
import { RenderPill, useRenderQueue } from './RenderQueue'
import { api } from '../api'
import { VersionHistory } from './VersionHistory'
import { SettingsDialog } from './Settings'
import * as Ic from './icons'

const RAIL: { id: Workspace; label: string; icon: React.FC<{ size?: number }> }[] = [
  { id: 'media', label: 'Media', icon: Ic.Film },
  { id: 'text', label: 'Text', icon: Ic.Type },
  { id: 'captions', label: 'Captions', icon: Ic.Captions },
  { id: 'color', label: 'Color', icon: Ic.Palette },
  { id: 'audio', label: 'Audio', icon: Ic.Music },
  { id: 'layers', label: 'Layers', icon: Ic.Layers },
  { id: 'viral', label: 'Viral', icon: Ic.Wand },
  { id: 'ai', label: 'AI Tools', icon: Ic.Sparkle },
  { id: 'export', label: 'Export', icon: Ic.Export },
]

export const Editor: React.FC<{ projectId: string }> = ({ projectId }) => {
  const load = useEditor((s) => s.load)
  const project = useEditor((s) => s.project)
  const loading = useEditor((s) => s.loading)
  const loadError = useEditor((s) => s.loadError)
  const workspace = useEditor((s) => s.workspace)
  useAutosave()
  useShortcuts()
  useRenderQueue()
  useAutoCutout()
  useAutoBackdrop()
  useExternalEdits()
  const chatOpen = useChat((s) => s.open)
  useEffect(() => { useChat.getState().forProject(projectId) }, [projectId])
  const [help, setHelp] = useState(false)

  useEffect(() => { load(projectId); return () => useEditor.getState().unload() }, [projectId, load])
  // refresh media library records (thumbnails, proxies) used by the project
  useEffect(() => { api.listMedia().then((m) => useEditor.getState().upsertMedia(m)).catch(() => {}) }, [projectId])

  if (loadError) return <div className="dash"><div className="dash-inner"><div className="note err">Couldn’t open this project: {loadError}</div><p><a href="#/" style={{ color: 'var(--accent-2)' }}>← Back to projects</a></p></div></div>
  if (loading || !project) return <div style={{ display: 'grid', placeItems: 'center', height: '100%' }} className="muted">Loading project…</div>

  return (
    <div className="app">
      <TopBar onHelp={() => setHelp(true)} />
      <div className={`editor ${chatOpen ? 'chat-open' : ''}`}>
        <nav className="rail">
          {RAIL.map((r) => (
            <button key={r.id} className={workspace === r.id ? 'active' : ''} onClick={() => useEditor.getState().setWorkspace(r.id)} title={r.label}>
              <r.icon size={19} />{r.label}
            </button>
          ))}
        </nav>
        <aside className="side">{renderWorkspace(workspace)}</aside>
        <section className="center"><Preview /></section>
        <section className="timeline-wrap"><Timeline /></section>
        <aside className="inspector">{chatOpen ? <ChatPanel /> : <Inspector />}</aside>
      </div>
      {help && <Modal title="Keyboard shortcuts" onClose={() => setHelp(false)}>
        <div className="shortcuts-grid">{SHORTCUTS.map(([k, d]) => <React.Fragment key={k}><span className="muted">{d}</span><span className="kbd">{k}</span></React.Fragment>)}</div>
      </Modal>}
    </div>
  )
}

function renderWorkspace(w: Workspace) {
  switch (w) {
    case 'media': return <MediaPanel />
    case 'text': return <TextPanel />
    case 'captions': return <CaptionsPanel />
    case 'color': return <ColorPanel />
    case 'audio': return <AudioPanel />
    case 'layers': return <LayersPanel />
    case 'viral': return <ViralPanel />
    case 'ai': return <AIPanel />
    case 'export': return <ExportPanel />
  }
}

const TopBar: React.FC<{ onHelp: () => void }> = ({ onHelp }) => {
  const project = useEditor((s) => s.project)!
  const saveState = useEditor((s) => s.saveState)
  const canUndo = useEditor((s) => s.past.length > 0)
  const canRedo = useEditor((s) => s.future.length > 0)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(project.name)
  useEffect(() => setName(project.name), [project.name])
  const commit = () => { setEditing(false); const n = name.trim(); if (n && n !== project.name) useEditor.getState().mutate((p) => ({ ...p, name: n })) }
  const conflict = useEditor((s) => s.conflict)
  const [history, setHistory] = useState(false)
  const [settings, setSettings] = useState(false)
  const chatOpen = useChat((s) => s.open)
  const keepMine = () => { api.overwriteNext(project.id); useEditor.setState({ conflict: false, saveState: 'dirty', project: { ...project } }) }
  return (
    <header className="topbar">
      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
      {history && <VersionHistory projectId={project.id} onClose={() => setHistory(false)} />}
      {conflict && <Modal title="Saved in another window" onClose={() => {}}>
        <p>This project was changed in another tab or window. Which version do you want to keep?</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => { useEditor.setState({ saveState: 'saved' }); location.reload() }}>Load the other version</button>
          <button className="btn primary" onClick={keepMine}>Keep this one</button>
        </div>
      </Modal>}
      <div className="logo" onClick={() => { location.hash = '#/' }} title="All projects"><img src={logo} alt="" />Cutlino</div>
      <span className="faint">/</span>
      {editing
        ? <input className="input" autoFocus style={{ width: 220 }} value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
        : <button className="btn ghost" onClick={() => setEditing(true)} title="Rename project"><b>{project.name}</b></button>}
      <span className="badge">{project.settings.width}×{project.settings.height} · {project.settings.fps}fps</span>
      <span className={`badge ${saveState === 'saved' ? 'ok' : saveState === 'error' ? 'err' : 'warn'}`}>{saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Save failed' : 'Unsaved'}</span>
      <div className="grow" />
      <button className="btn ghost icon" disabled={!canUndo} title="Undo (⌘Z)" onClick={() => useEditor.getState().undo()}><Ic.Undo size={16} /></button>
      <button className="btn ghost icon" disabled={!canRedo} title="Redo (⇧⌘Z)" onClick={() => useEditor.getState().redo()}><Ic.Redo size={16} /></button>
      <button className="btn ghost icon" title="Keyboard shortcuts" onClick={onHelp}><Ic.Keyboard size={16} /></button>
      <button className="btn ghost sm" title="Earlier versions of this project" onClick={() => setHistory(true)}>History</button>
      <button className="btn ghost sm" title="API keys" onClick={() => setSettings(true)}>Settings</button>
      <button className={`btn ${chatOpen ? 'primary' : ''}`} title="AI chat" aria-pressed={chatOpen} onClick={() => useChat.getState().setOpen(!chatOpen)}><Ic.Sparkle size={15} />AI chat</button>
      <RenderPill />
      <button className="btn primary" onClick={() => useEditor.getState().setWorkspace('export')}><Ic.Export size={15} />Export</button>
    </header>
  )
}
