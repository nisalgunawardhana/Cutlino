// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React from 'react'
import { useEditor } from '../store/editor'
import { retryCutout } from '../lib/autoCutout'
import { retryBackdrops, useBackdropJobs } from '../lib/autoBackdrop'

/** Progress of the automatic “Behind me” cut-out, or why it failed. */
export const CutStatus: React.FC = () => {
  const cutting = useEditor((s) => s.cutting)
  const error = useEditor((s) => s.cutError)
  const job = useEditor((s) => Object.values(s.jobs).find((j) => j.kind === 'bgremove' && (j.status === 'running' || j.status === 'queued')))
  const { left, jobId, error: bgError } = useBackdropJobs()
  const bg = useEditor((s) => (jobId ? s.jobs[jobId] : undefined))
  if (jobId) return <div className="cut-status"><span className="spin" />Changing the background… {bg ? `${Math.round(bg.progress * 100)}%` : ''} · {left} clip{left === 1 ? '' : 's'} left</div>
  if (bgError && !cutting) return <div className="cut-status"><span>Background stopped: {bgError}</span><button className="btn sm" onClick={retryBackdrops}>Try again</button></div>
  if (cutting) return <div className="cut-status"><span className="spin" />Cutting you out… {job ? `${Math.round(job.progress * 100)}%` : ''}</div>
  if (error) return <div className="cut-status"><span>Cut-out failed: {error}</span><button className="btn sm" onClick={retryCutout}>Try again</button></div>
  return null
}
