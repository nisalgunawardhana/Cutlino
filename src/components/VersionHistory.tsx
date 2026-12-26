// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import { api, type ProjectVersion } from '../api'
import { useEditor } from '../store/editor'
import { Modal, fmtDur } from './ui'

/** Restoring is an ordinary edit, so Undo brings the current state back. */
export const VersionHistory: React.FC<{ projectId: string; onClose: () => void }> = ({ projectId, onClose }) => {
  const [list, setList] = useState<ProjectVersion[] | null>(null)
  useEffect(() => { api.versions(projectId).then(setList).catch((e) => { useEditor.getState().toast('error', e.message); onClose() }) }, [projectId]) // eslint-disable-line
  const restore = async (v: string) => {
    try {
      const old = await api.version(projectId, v)
      useEditor.getState().mutate(() => old)
      useEditor.getState().select([])
      useEditor.getState().toast('success', 'Earlier version restored — ⌘/Ctrl+Z to go back')
      onClose()
    } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
  }
  return (
    <Modal title="Earlier versions" onClose={onClose}>
      {list === null && <div className="muted">Loading…</div>}
      {list?.length === 0 && <div className="muted">No earlier versions yet. A copy is kept every few minutes while you edit.</div>}
      {list?.map((v) => (
        <div key={v.id} className="row" style={{ justifyContent: 'space-between', gap: 16, marginBottom: 6 }}>
          <span>{new Date(v.savedAt).toLocaleString()} <span className="faint">· {v.clipCount} clips · {fmtDur(v.duration)}</span></span>
          <button className="btn sm" onClick={() => restore(v.id)}>Restore</button>
        </div>
      ))}
    </Modal>
  )
}
