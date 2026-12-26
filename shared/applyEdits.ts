// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { applyCommand, isJobCommand, type Command, type PureCommand } from './commands'
import { syncLayouts } from './layout'
import { magnetize, mainTrackId, placeOnMain } from './magnet'
import type { MediaAsset, Project } from './types'

/** Applies commands to a saved project the way the editor would, for changes made from outside it (MCP). Job commands need the editor and are returned. */
export function applyEdits(project: Project, commands: Command[], media: Record<string, MediaAsset>) {
  let cur = project
  let applied = 0
  const errors: string[] = []
  const needsEditor: string[] = []
  for (const c of commands) {
    if (isJobCommand(c)) { needsEditor.push(c.action); continue }
    try {
      const cmd = c as PureCommand
      const original = cmd.action === 'duplicate' ? cur.clips.find((x) => x.id === cmd.target) : undefined
      const onMain = original && original.trackId === mainTrackId(cur)
      cur = applyCommand(cur, cmd, { media })
      if (onMain) {
        const index = cur.clips.filter((x) => x.trackId === original.trackId && x.start <= original.start).length
        cur = placeOnMain(cur, cur.clips[cur.clips.length - 1].id, index)
      }
      applied++
    } catch (e) { errors.push(`${c.action}: ${e instanceof Error ? e.message : String(e)}`) }
  }
  if (cur !== project) cur = syncLayouts(magnetize(cur, project), media)
  return { project: cur, applied, errors, needsEditor }
}
