// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React from 'react'
import { useEditor } from '../store/editor'
import { api } from '../api'
import { Progress } from './ui'

export const Toasts: React.FC = () => {
  const toasts = useEditor((s) => s.toasts)
  return <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`} onClick={() => useEditor.getState().dismissToast(t.id)}>{t.text}</div>)}</div>
}

export const JobTray: React.FC = () => {
  const jobs = Object.values(useEditor((s) => s.jobs)).filter((j) => j.kind !== 'proxy' || j.status === 'running')
  if (!jobs.length) return null
  return (
    <div className="jobtray">
      {jobs.map((j) => (
        <div className="job" key={j.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b style={{ fontSize: 12 }}>{j.label}</b>
            {(j.status === 'running' || j.status === 'queued') && <button className="btn sm ghost" onClick={() => api.cancelJob(j.id)}>Cancel</button>}
            {j.status === 'done' && <span className="badge ok">Done</span>}
            {j.status === 'error' && <span className="badge err">Failed</span>}
            {j.status === 'cancelled' && <span className="badge">Cancelled</span>}
          </div>
          <div className="faint" style={{ fontSize: 11, margin: '3px 0 6px' }}>{j.status === 'error' ? j.error : j.message}</div>
          <Progress value={j.progress} />
        </div>
      ))}
    </div>
  )
}
