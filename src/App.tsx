// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import { Dashboard } from './components/Dashboard'
import { Editor } from './components/Editor'
import { Toasts, JobTray } from './components/Overlays'
import { ErrorBoundary } from './components/ErrorBoundary'

function useHashRoute() {
  const [h, setH] = useState(location.hash)
  useEffect(() => { const f = () => setH(location.hash); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  const m = h.match(/^#\/p\/([\w-]+)/)
  return m ? m[1] : null
}

export const App: React.FC = () => {
  const projectId = useHashRoute()
  return (
    <>
      <ErrorBoundary key={projectId ?? 'home'}>{projectId ? <Editor key={projectId} projectId={projectId} /> : <Dashboard />}</ErrorBoundary>
      <Toasts />
      <JobTray />
    </>
  )
}
