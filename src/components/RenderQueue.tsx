// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useRef, useState } from 'react'
import type { ExportRecord } from '@shared/types'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { Progress, fmtBytes } from './ui'

const active = (e: ExportRecord) => e.status === 'running' || e.status === 'queued'
export const exportLabel = (e: ExportRecord) => e.preset.label ?? `${e.preset.width}×${e.preset.height} ${e.preset.codec.toUpperCase()}`

/**
 * Keeps the render queue fresh for the whole editor session: polls every second while anything is rendering (and once on load, so
 * renders started before a page reload reappear) and announces when a render finishes or fails — whichever panel you are in.
 */
export function useRenderQueue() {
  const exportsList = useEditor((s) => s.exports)
  const seen = useRef<Map<string, ExportRecord['status']>>(new Map())
  const initial = useRef(true)
  useEffect(() => { void useEditor.getState().refreshExports() }, [])
  const hasActive = exportsList.some(active)
  useEffect(() => {
    if (!hasActive) return
    const t = setInterval(() => { void useEditor.getState().refreshExports() }, 1000)
    return () => clearInterval(t)
  }, [hasActive])
  useEffect(() => {
    for (const e of exportsList) {
      const before = seen.current.get(e.id)
      if (!initial.current && before && active({ ...e, status: before }) && !active(e)) {
        if (e.status === 'done') useEditor.getState().toast('success', `Render finished: ${e.projectName} · ${exportLabel(e)}${e.size ? ` (${fmtBytes(e.size)})` : ''} — download it from the render queue`)
        else if (e.status === 'error') useEditor.getState().toast('error', `Render failed: ${e.projectName} · ${e.error ?? ''}`)
      }
      seen.current.set(e.id, e.status)
    }
    initial.current = false
  }, [exportsList])
}

/** Top-bar indicator: shows the render in progress, how many are waiting, and opens the queue. */
export const RenderPill: React.FC = () => {
  const list = useEditor((s) => s.exports)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open])
  const running = list.filter((e) => e.status === 'running')
  const waiting = list.filter((e) => e.status === 'queued')
  const recent = list.filter((e) => !active(e)).slice(0, 4)
  if (!running.length && !waiting.length && !recent.some((e) => e.status === 'done' && Date.now() - new Date(e.createdAt).getTime() < 15 * 60_000)) return null
  const cur = running[0]
  const pct = cur ? Math.round(cur.progress * 100) : 0
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button className="btn" onClick={() => setOpen((o) => !o)} title="Render queue — keep editing while videos render" style={{ gap: 8, minWidth: 150 }}>
        {cur || waiting.length ? <>
          <span className="spin" aria-hidden />
          <span>{cur ? `Rendering ${pct}%` : `Queued · ${waiting.length}`}{cur && waiting.length ? ` · +${waiting.length}` : ''}</span>
        </> : <span>✓ Render ready</span>}
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: 340, maxHeight: 420, overflow: 'auto', zIndex: 60, background: 'var(--bg-1)', border: '1px solid var(--line-2)', borderRadius: 10, padding: 10, boxShadow: '0 12px 40px rgba(0,0,0,.45)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}><b>Render queue</b><button className="btn sm ghost" onClick={() => { useEditor.getState().setWorkspace('export'); setOpen(false) }}>Export settings →</button></div>
          {[...running, ...waiting, ...recent].map((e) => <QueueRow key={e.id} e={e} />)}
          <div className="faint" style={{ fontSize: 11, marginTop: 8 }}>Renders run in the background from a snapshot of the project, one at a time — you can keep editing.</div>
        </div>
      )}
    </div>
  )
}

export const QueueRow: React.FC<{ e: ExportRecord; compact?: boolean }> = ({ e }) => {
  const refresh = () => useEditor.getState().refreshExports()
  return (
    <div className="note" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 6 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${e.projectName} · ${exportLabel(e)}`}><b>{e.projectName}</b> <span className="faint">· {exportLabel(e)}</span></span>
        <span className={`badge ${e.status === 'done' ? 'ok' : e.status === 'error' ? 'err' : 'warn'}`}>{e.status === 'queued' ? `queued${e.queuePosition ? ` #${e.queuePosition}` : ''}` : e.status}</span>
      </div>
      {active(e) && <><Progress value={e.progress} /><div className="row" style={{ justifyContent: 'space-between' }}><span className="faint">{e.status === 'queued' ? 'Waiting for the current render to finish' : `${Math.round(e.progress * 100)}%`}</span><button className="btn sm" onClick={async () => { await api.cancelJob(e.id); void refresh() }}>Cancel</button></div></>}
      {e.status === 'error' && <div style={{ color: 'var(--err)', fontSize: 11, wordBreak: 'break-word' }}>{e.error}</div>}
      {e.status === 'done' && e.url && <div className="row"><a className="btn sm primary" href={e.url} download>Download {e.size ? fmtBytes(e.size) : ''}</a><span className="faint">{e.durationMs ? `rendered in ${(e.durationMs / 1000).toFixed(0)}s` : ''}</span><div className="grow" /><button className="btn sm ghost danger" onClick={async () => { await api.deleteExport(e.id); void refresh() }}>Delete</button></div>}
      {(e.status === 'error' || e.status === 'cancelled') && <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn sm ghost danger" onClick={async () => { await api.deleteExport(e.id); void refresh() }}>Remove</button></div>}
    </div>
  )
}
