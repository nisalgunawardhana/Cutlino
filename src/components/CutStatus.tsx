import React from 'react'
import { useEditor } from '../store/editor'
import { retryCutout } from '../lib/autoCutout'

/** Progress of the automatic “Behind me” cut-out, or why it failed. */
export const CutStatus: React.FC = () => {
  const cutting = useEditor((s) => s.cutting)
  const error = useEditor((s) => s.cutError)
  const job = useEditor((s) => Object.values(s.jobs).find((j) => j.kind === 'bgremove' && (j.status === 'running' || j.status === 'queued')))
  if (cutting) return <div className="cut-status"><span className="spin" />Cutting you out… {job ? `${Math.round(job.progress * 100)}%` : ''}</div>
  if (error) return <div className="cut-status"><span>Cut-out failed: {error}</span><button className="btn sm" onClick={retryCutout}>Try again</button></div>
  return null
}
