// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Background blur / replace needs the person cut out, which takes a while. This watches the project and cuts whatever
 * a changed background still needs, one stretch at a time. The request lives in the project, so a page reload or a
 * failed clip does not lose the rest.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { Clip, Cutout, Project } from '@shared/types'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { waitJob } from './aiJobs'

export const useBackdropJobs = create<{ left: number; jobId: string | null; error: string | null }>(() => ({ left: 0, jobId: null, error: null }))

/** neighbouring pieces of one video closer than this are cut out in one go */
const JOIN_GAP = 5
const MAX_SPAN = 600
/** pieces that failed or were cancelled, so they are not retried on every edit */
const failed = new Set<string>()
let running = false
let check = () => {}

const range = (c: Clip) => ({ from: c.in, to: c.in + c.duration * c.speed })
const covers = (m: Cutout | null | undefined, c: Clip) => !!m && range(c).from >= m.from - 0.05 && range(c).to <= m.to + 0.05
const key = (c: Clip) => `${c.id}:${c.mediaId}:${range(c).from.toFixed(1)}-${range(c).to.toFixed(1)}`
/** video clips whose changed background cannot be shown yet */
export const pendingBackdrops = (p: Project) => p.clips.filter((c) => c.type === 'video' && c.mediaId && c.backdrop && !covers(c.cutout, c))

async function work() {
  if (running) return
  running = true
  try {
    for (;;) {
      const { project, cutting, txnBase } = useEditor.getState()
      if (!project || cutting || txnBase) break // "behind me" is cutting: it may produce what is needed here
      const pending = pendingBackdrops(project)
      const todo = pending.filter((c) => !failed.has(key(c)))
      useBackdropJobs.setState({ left: todo.length })
      const first = todo[0]
      if (!first) break
      const apply = (found: Cutout) => useEditor.getState().mutate((p) => ({
        ...p,
        // only clips that still want a new background: the user may have pressed Restore meanwhile
        clips: p.clips.map((c) => (c.mediaId === first.mediaId && c.backdrop && covers(found, c) ? { ...c, cutout: found } : c)),
      }), { history: false })
      if (covers(first.subject, first)) { apply(first.subject!); continue }
      let { from, to } = range(first)
      for (const c of todo.filter((x) => x.mediaId === first.mediaId).sort((a, b) => a.in - b.in)) {
        const r = range(c)
        if (r.from <= to + JOIN_GAP && r.to >= from - JOIN_GAP && Math.max(to, r.to) - Math.min(from, r.from) <= MAX_SPAN) { from = Math.min(from, r.from); to = Math.max(to, r.to) }
      }
      try {
        const { job } = await api.ai.removeBackground({ project, clipId: first.id, range: { from, to } })
        useBackdropJobs.setState({ jobId: job.id, error: null })
        const done = await waitJob(job)
        // Cancel means stop, not “go on with the next clip”
        if (done.status === 'cancelled') {
          for (const c of todo) failed.add(key(c))
          useBackdropJobs.setState({ error: 'Cancelled' })
          break
        }
        if (done.status !== 'done') throw new Error(done.error ?? 'Failed')
        const r = done.result as { cutout: Cutout; media: Parameters<ReturnType<typeof useEditor.getState>['upsertMedia']>[0] }
        if (useEditor.getState().project?.id !== project.id) break
        useEditor.getState().upsertMedia(r.media)
        apply(r.cutout)
      } catch (e) {
        for (const c of todo) if (c.mediaId === first.mediaId && range(c).from >= from - 0.05 && range(c).to <= to + 0.05) failed.add(key(c))
        useBackdropJobs.setState({ error: (e as Error).message })
      }
    }
  } finally {
    running = false
    useBackdropJobs.setState({ jobId: null })
  }
}

export function useAutoBackdrop() {
  useEffect(() => {
    let timer: number | undefined
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void work(), 600) }
    check = schedule
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.project?.id !== prev.project?.id) { failed.clear(); useBackdropJobs.setState({ left: 0, error: null }) }
      if (s.project !== prev.project || s.txnBase !== prev.txnBase || s.cutting !== prev.cutting) schedule()
    })
    schedule()
    return () => { unsub(); window.clearTimeout(timer); check = () => {} }
  }, [])
}

export function retryBackdrops() { failed.clear(); useBackdropJobs.setState({ error: null }); check() }
