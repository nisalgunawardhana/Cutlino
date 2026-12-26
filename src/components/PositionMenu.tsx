// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useRef, useState } from 'react'
import type { Anchor } from '@shared/position'
import { alignSelection } from '../lib/stage'
import { useEditor } from '../store/editor'

const SIDES: Anchor[] = [-1, 0, 1]
const ROWS = ['Top', 'Middle', 'Bottom'], COLS = ['left', 'centre', 'right']

const align = (col: Anchor | null, row: Anchor | null) => {
  if (!alignSelection(col, row)) useEditor.getState().toast('info', 'Move the playhead onto the selected item to position it')
}

/** The alignment buttons, used by the preview toolbar and the inspector. */
export const AlignGrid: React.FC = () => (
  <>
    <div className="pos-grid">
      {SIDES.map((row, r) => SIDES.map((col, c) => <button key={`${r}${c}`} title={`${ROWS[r]} ${COLS[c]}`} aria-label={`${ROWS[r]} ${COLS[c]}`} onClick={() => align(col, row)}><i /></button>))}
    </div>
    <div className="row" style={{ gap: 4 }}>
      <button className="btn sm grow" onClick={() => align(0, null)}>Centre ↔</button>
      <button className="btn sm grow" onClick={() => align(null, 0)}>Centre ↕</button>
    </div>
    <div className="faint">Drag on the preview to move. ⌥ + arrows nudges.</div>
  </>
)

/** One place to centre or align whatever is selected on the preview. */
export const PositionMenu: React.FC = () => {
  const active = useEditor((s) => s.captionsPicked || s.selection.length > 0)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close, true)
    return () => window.removeEventListener('pointerdown', close, true)
  }, [open])
  return (
    <div className="pos-menu" ref={ref}>
      <button className="btn ghost sm" disabled={!active} title="Centre or align the selected item" onClick={() => setOpen(!open)}>Position</button>
      {open && active && (
        <div className="pos-pop"><AlignGrid /></div>
      )}
    </div>
  )
}
