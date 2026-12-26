// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useState } from 'react'
import type { ColorGrade, HslBand } from '@shared/types'
import { HSL_BANDS } from '@shared/effects'
import { useEditor } from '../store/editor'
import { Slider } from './ui'

/** Hue, saturation and lightness for one colour at a time. */
export const HslPanel: React.FC<{ g: ColorGrade; set: (s: Partial<ColorGrade>) => void }> = ({ g, set }) => {
  const [band, setBand] = useState<HslBand>('orange')
  const cur = g.hsl?.[band] ?? { h: 0, s: 0, l: 0 }
  const change = (patch: Partial<typeof cur>) => set({ hsl: { ...g.hsl, [band]: { ...cur, ...patch } } })
  const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
  return (
    <>
      <div className="chips">{HSL_BANDS.map((b) => <button key={b.id} className="swatch" title={b.label} style={{ background: b.css, outline: band === b.id ? '2px solid var(--text)' : 'none' }} onClick={() => setBand(b.id)} />)}</div>
      <div className="faint" style={{ fontSize: 11 }}>{HSL_BANDS.find((b) => b.id === band)!.label}</div>
      <Slider label="Hue" value={cur.h} min={-1} max={1} step={0.01} def={0} onChange={(h) => change({ h })} {...txn} />
      <Slider label="Saturation" value={cur.s} min={-1} max={1} step={0.01} def={0} onChange={(s) => change({ s })} {...txn} />
      <Slider label="Lightness" value={cur.l} min={-1} max={1} step={0.01} def={0} onChange={(l) => change({ l })} {...txn} />
    </>
  )
}
