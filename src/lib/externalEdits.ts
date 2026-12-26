// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { useEffect } from 'react'
import { api } from '../api'
import { useEditor } from '../store/editor'

/** Shows changes made outside this window (Claude Desktop through MCP, or another tab) as one undo step. */
export function useExternalEdits() {
  useEffect(() => {
    let busy = false
    const idle = () => { const s = useEditor.getState(); return s.project && s.saveState === 'saved' && !s.txnBase && !s.conflict ? s.project : null }
    const check = async () => {
      const before = idle()
      if (!before || busy || document.hidden) return
      busy = true
      try {
        const { updatedAt } = await api.revision(before.id)
        const known = api.knownRevision(before.id)
        if (!known || updatedAt === known || idle() !== before) return
        const next = await api.peekProject(before.id)
        // edited here in the meantime: leave it, the next save will ask which version to keep
        if (idle() !== before) return
        api.adoptRevision(before.id, next.project.updatedAt)
        const { past, media } = useEditor.getState()
        useEditor.setState({ project: next.project, media: { ...media, ...next.media }, past: [...past, before].slice(-100), future: [], saveState: 'saved', ghost: null })
        useEditor.getState().toast('info', 'The project was changed from outside — ⌘Z to undo')
      } catch { /* the server is restarting; try again */ } finally { busy = false }
    }
    const t = window.setInterval(check, 3000)
    return () => window.clearInterval(t)
  }, [])
}
