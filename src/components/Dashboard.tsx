// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useCallback, useEffect, useState } from 'react'
import logo from '../assets/logo.png'
import { api, type Health, type ProjectSummary } from '../api'
import { PLATFORMS } from '@shared/formats'
import { Modal, fmtDur } from './ui'
import * as Ic from './icons'
import { SettingsDialog } from './Settings'
import { useEditor } from '../store/editor'

export const Dashboard: React.FC = () => {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [health, setHealth] = useState<Health | null>(null)
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null)
  const toast = useEditor((s) => s.toast)

  const refresh = useCallback(() => api.listProjects().then(setProjects).catch((e) => setErr(e.message)), [])
  useEffect(() => { refresh(); api.health().then(setHealth).catch(() => {}) }, [refresh])

  const [settings, setSettings] = useState(false)
  const open = (id: string) => { location.hash = `#/p/${id}` }
  return (
    <div className="dash"><div className="dash-inner">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 28 }}>
        <div className="logo" style={{ fontSize: 20 }}><img src={logo} alt="" style={{ width: 30, height: 30, borderRadius: 9 }} />Cutlino</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={() => setSettings(true)}>Settings</button>
          <button className="btn primary" onClick={() => setCreating(true)}><Ic.Plus size={15} />New project</button>
        </div>
      </div>
      {settings && <SettingsDialog onClose={() => { setSettings(false); api.health().then(setHealth).catch(() => {}) }} />}
      <h1 style={{ fontSize: 26, letterSpacing: '-.02em', margin: '0 0 6px' }}>Projects</h1>
      <p className="muted" style={{ margin: '0 0 22px' }}>AI-assisted video editing for TikTok, Reels, Shorts and YouTube — English and සිංහල captions included.</p>

      {err && <div className="note err" style={{ marginBottom: 16 }}>Cannot reach the Cutlino server: {err}. Start it with <span className="kbd">npm run dev</span>.</div>}
      {health && <Capabilities health={health} />}
      {projects === null && !err && <div className="muted">Loading…</div>}
      {projects?.length === 0 && (
        <div className="empty" style={{ padding: 60 }}>
          <div style={{ fontSize: 15, color: 'var(--text)', marginBottom: 6 }}>No projects yet</div>
          Create your first project, import your clips, and start editing.
          <div style={{ marginTop: 16 }}><button className="btn primary" onClick={() => setCreating(true)}>Create project</button></div>
        </div>
      )}
      <div className="proj-grid">
        {projects?.map((p) => (
          <div key={p.id} className="proj-card" onClick={() => open(p.id)}>
            <div className="pt" style={p.thumb ? { backgroundImage: `url(${p.thumb})` } : undefined}>{!p.thumb && <Ic.Film size={30} />}
              <span className="badge" style={{ position: 'absolute', right: 8, bottom: 8, background: 'rgba(0,0,0,.7)', color: 'white' }}>{p.settings.width}×{p.settings.height}</span>
            </div>
            <div className="pi">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</b>
                <div className="row" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
                  <button className="btn ghost icon sm" title="Rename" onClick={() => setRenaming(p)}>✎</button>
                  <button className="btn ghost icon sm" title="Duplicate" onClick={async () => { await api.duplicateProject(p.id); refresh() }}><Ic.Copy size={13} /></button>
                  <button className="btn ghost icon sm danger" title="Delete" onClick={async () => { if (confirm(`Delete “${p.name}”? Media files are kept in the library.`)) { await api.deleteProject(p.id); refresh() } }}><Ic.Trash size={13} /></button>
                </div>
              </div>
              <div className="faint" style={{ fontSize: 11.5, marginTop: 3 }}>{p.clipCount} clips · {fmtDur(p.duration)} · {new Date(p.updatedAt).toLocaleString()}</div>
            </div>
          </div>
        ))}
      </div>
      {creating && <NewProject onClose={() => setCreating(false)} onCreate={async (name, platform) => {
        try { const pf = PLATFORMS.find((x) => x.id === platform); const p = await api.createProject(name, pf ? { width: pf.width, height: pf.height, fps: pf.fps, platform: pf.id } : undefined); open(p.id) } catch (e) { toast('error', (e as Error).message) }
      }} />}
      {renaming && <RenameModal initial={renaming.name} onClose={() => setRenaming(null)} onSave={async (name) => {
        const full = await api.getProject(renaming.id); await api.saveProject({ ...full.project, name }); setRenaming(null); refresh()
      }} />}
    </div></div>
  )
}

const Capabilities: React.FC<{ health: Health }> = ({ health }) => {
  const f = health.features
  const items = [
    { ok: f.gemini, label: 'Gemini (assistant, captions, backgrounds)', hint: 'add a key in Settings' },
    { ok: f.openaiWhisper, label: 'Whisper API (captions)', hint: 'add a key in Settings' },
    { ok: f.segmentationModel, label: 'Background removal model', hint: 'npm run setup' },
    { ok: f.detectionModel, label: 'Object detection model', hint: 'npm run setup' },
  ]
  if (items.every((i) => i.ok)) return null
  return (
    <div className="note" style={{ marginBottom: 20 }}>
      <b>Integrations</b>
      <div className="row" style={{ flexWrap: 'wrap', gap: 14, marginTop: 6 }}>
        {items.map((i) => <span key={i.label}><span className={`badge ${i.ok ? 'ok' : 'warn'}`}>{i.ok ? 'ready' : 'not configured'}</span> {i.label}{!i.ok && <span className="faint"> — {i.hint}</span>}</span>)}
      </div>
    </div>
  )
}

const NewProject: React.FC<{ onClose: () => void; onCreate: (name: string, platform: string) => void }> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('Untitled project')
  const [platform, setPlatform] = useState('youtube-hd')
  return (
    <Modal title="New project" onClose={onClose}>
      <div className="col" style={{ gap: 14 }}>
        <div><div className="label" style={{ marginBottom: 4 }}>Name</div><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && onCreate(name.trim(), platform)} /></div>
        <div><div className="label" style={{ marginBottom: 6 }}>Format</div>
          <div className="preset-grid">
            {PLATFORMS.map((p) => (
              <button key={p.id} className={`preset ${platform === p.id ? 'active' : ''}`} onClick={() => setPlatform(p.id)}><b>{p.label}</b><span>{p.width}×{p.height} · {p.aspect} · {p.fps}fps</span></button>
            ))}
          </div></div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={() => onCreate(name.trim(), platform)}>Create</button></div>
      </div>
    </Modal>
  )
}
const RenameModal: React.FC<{ initial: string; onClose: () => void; onSave: (n: string) => void }> = ({ initial, onClose, onSave }) => {
  const [n, setN] = useState(initial)
  return <Modal title="Rename project" onClose={onClose}><div className="col"><input className="input" autoFocus value={n} onChange={(e) => setN(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && n.trim() && onSave(n.trim())} /><div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => n.trim() && onSave(n.trim())}>Save</button></div></div></Modal>
}
