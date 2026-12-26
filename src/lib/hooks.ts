// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { useEffect } from 'react'
import { api, ApiError } from '../api'
import { useEditor } from '../store/editor'
import { clipEnd, projectDuration } from '@shared/timeline'
import { nudgeSelection } from './stage'

/** Debounced autosave: PUT the project 900 ms after the last change. */
export function useAutosave() {
  useEffect(() => {
    let timer: number | undefined
    let inFlight = false
    const flush = async () => {
      const { project, saveState, txnBase } = useEditor.getState()
      // mid-drag positions are not final (a clip can briefly start before 00:00); endTxn triggers the save
      if (!project || saveState !== 'dirty' || inFlight || txnBase || useEditor.getState().conflict) return
      inFlight = true
      useEditor.getState().setSaveState('saving')
      const snapshot = project
      try {
        await api.saveProject(snapshot)
        // if edited while saving, remain dirty
        useEditor.getState().setSaveState(useEditor.getState().project === snapshot ? 'saved' : 'dirty')
      } catch (e) {
        useEditor.getState().setSaveState('error')
        // saved somewhere else meanwhile: stop and let the user choose which version to keep
        if (e instanceof ApiError && e.status === 409) useEditor.setState({ conflict: true })
        else useEditor.getState().toast('error', `Autosave failed: ${(e as Error).message}`)
      } finally { inFlight = false; if (useEditor.getState().saveState === 'dirty') schedule() }
    }
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(flush, 900) }
    const unsub = useEditor.subscribe((s, prev) => { if ((s.project !== prev.project || s.txnBase !== prev.txnBase) && s.saveState === 'dirty') schedule() })
    const beforeUnload = (e: BeforeUnloadEvent) => { if (useEditor.getState().saveState !== 'saved') { flush(); e.preventDefault() } }
    window.addEventListener('beforeunload', beforeUnload)
    return () => { unsub(); window.clearTimeout(timer); window.removeEventListener('beforeunload', beforeUnload); flush() }
  }, [])
}

export const SHORTCUTS: [string, string][] = [
  ['Space', 'Play / pause'], ['S', 'Split at playhead'], ['Delete / Backspace', 'Delete selected'], ['⌘/Ctrl + Z', 'Undo'], ['⇧⌘/Ctrl + Z', 'Redo'],
  ['⌘/Ctrl + D', 'Duplicate clip'], ['⌘/Ctrl + C / V', 'Copy / paste clips'], ['⇧⌘/Ctrl + V', 'Paste effects onto selection'], ['M', 'Add marker'], ['I / O', 'Mark in / out'], ['X', 'Clear in / out'], ['⌘/Ctrl + A', 'Select all clips'], ['← / →', 'Step one frame'], ['⇧ + ← / →', 'Jump one second'], ['↑ / ↓', 'Previous / next clip edge'],
  ['Home / End', 'Go to start / end'], ['+ / −', 'Zoom timeline'], ['⌘/Ctrl + wheel', 'Zoom at cursor'], ['[ / ]', 'Trim clip start / end to playhead'], ['N', 'Toggle snapping'], ['C', 'Crop clip'], ['Drag a layer name', 'Reorder video layers'], ['Drag on preview', 'Move / resize pictures, text and captions'], ['⇧ / ⌘ while dragging', 'Straight line / no snapping'], ['⌥ + arrows (⇧ for 10px)', 'Nudge the selected item'], ['Drag media or a text style onto preview', 'Add it where you drop it'], ['Drag empty timeline', 'Box-select clips'], ['⇧ + click', 'Select a range'], ['⌘/Ctrl + click', 'Add / remove from selection'], ['Esc', 'Deselect / cancel crop'],
]

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        if (!(t as HTMLInputElement).type || (t as HTMLInputElement).type === 'range') { /* range inputs: let shortcuts through except arrows */ if (e.key.startsWith('Arrow')) return } else return
      }
      const s = useEditor.getState()
      const p = s.project
      if (!p || s.cropId) return // the crop tool handles its own keys
      const mod = e.metaKey || e.ctrlKey
      const fps = p.settings.fps
      const k = e.key.toLowerCase()
      if (k === ' ') { e.preventDefault(); s.togglePlay() }
      else if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo() }
      else if (mod && k === 'y') { e.preventDefault(); s.redo() }
      else if (mod && k === 'd') { e.preventDefault(); if (s.selection.length === 1) s.dispatch({ action: 'duplicate', target: s.selection[0] }) }
      else if (mod && k === 'c') { if (s.selection.length && !window.getSelection()?.toString()) { e.preventDefault(); s.copy() } }
      else if (mod && k === 'v') { e.preventDefault(); if (e.shiftKey || e.altKey) s.pasteEffects(); else s.paste() }
      else if (!mod && k === 'm') s.addMarker()
      else if (!mod && (k === 'i' || k === 'o')) s.markInOut(k === 'i' ? 'in' : 'out')
      else if (!mod && k === 'x') s.markInOut(null)
      else if (mod && k === 'a') { e.preventDefault(); s.select(p.clips.map((c) => c.id)) }
      else if (mod && k === 's') { e.preventDefault(); s.toast('success', 'Project autosaves — nothing to do') }
      else if (!mod && k === 's') { e.preventDefault(); s.splitAtPlayhead() }
      else if (k === 'delete' || k === 'backspace') { if (s.selection.length) { e.preventDefault(); s.dispatch({ action: 'delete', target: s.selection, ripple: s.ripple }); s.select([]) } }
      else if (e.altKey && k.startsWith('arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        nudgeSelection(k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0)
      }
      else if (k === 'arrowleft') { e.preventDefault(); s.seek(s.playhead - (e.shiftKey ? 1 : 1 / fps)) }
      else if (k === 'arrowright') { e.preventDefault(); s.seek(s.playhead + (e.shiftKey ? 1 : 1 / fps)) }
      else if (k === 'arrowup' || k === 'arrowdown') {
        e.preventDefault()
        const edges = [...new Set(p.clips.flatMap((c) => [c.start, clipEnd(c)]))].sort((a, b) => a - b)
        const next = k === 'arrowdown' ? edges.find((x) => x > s.playhead + 0.001) : [...edges].reverse().find((x) => x < s.playhead - 0.001)
        if (next !== undefined) s.seek(next)
      }
      else if (k === 'home') { e.preventDefault(); s.seek(0) }
      else if (k === 'end') { e.preventDefault(); s.seek(projectDuration(p)) }
      else if (!mod && (k === '=' || k === '+')) s.setZoom(s.pxPerSec * 1.4)
      else if (!mod && k === '-') s.setZoom(s.pxPerSec / 1.4)
      else if (!mod && k === 'c') { e.preventDefault(); s.openCrop() }
      else if (!mod && k === 'n') useEditor.setState({ snap: !s.snap })
      else if (k === '[' || k === ']') {
        const id = s.selection[0]
        if (id) s.dispatch(k === '[' ? { action: 'trim', target: id, start: s.playhead } : { action: 'trim', target: id, end: s.playhead })
      }
      else if (k === 'escape') s.select([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
