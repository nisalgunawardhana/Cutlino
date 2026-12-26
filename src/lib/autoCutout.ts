// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * “Behind me” needs the person cut out. Rather than each button starting that itself, this watches the project and cuts
 * whatever is missing — however it got switched on: toggle, template, drag and drop, AI assistant, or a new caption.
 */
import { useEffect } from 'react'
import { missingSubjects } from '@shared/behind'
import { useEditor } from '../store/editor'
import { cutOutSubjects, forgetCutouts } from './aiJobs'

let check = () => {}
/** the stretch that last failed, so it is not retried on every edit */
let failed = ''

export function useAutoCutout() {
  useEffect(() => {
    let timer: number | undefined
    const run = async () => {
      const { project, txnBase, cutting } = useEditor.getState()
      if (!project || txnBase || cutting) return
      const needs = missingSubjects(project)
      if (!needs.length) { if (useEditor.getState().cutError) useEditor.setState({ cutError: null }); return }
      const sig = JSON.stringify(needs)
      if (sig === failed) return
      useEditor.setState({ cutting: true, cutError: null })
      try {
        await cutOutSubjects()
        useEditor.getState().toast('success', 'You are cut out — “Behind me” is ready')
      } catch (e) {
        failed = sig
        useEditor.setState({ cutError: (e as Error).message })
      }
      useEditor.setState({ cutting: false })
      schedule()
    }
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(run, 500) }
    check = schedule
    const unsub = useEditor.subscribe((s, prev) => { if (s.project !== prev.project || s.txnBase !== prev.txnBase) schedule() })
    schedule()
    return () => { unsub(); window.clearTimeout(timer); check = () => {} }
  }, [])
}

export function retryCutout() { failed = ''; useEditor.setState({ cutError: null }); check() }

/** Throws the current cut-outs away, so they are made again. */
export function redoCutout() {
  forgetCutouts()
  failed = ''
  useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((c) => (c.subject ? { ...c, subject: null } : c)) }), { history: false })
}
