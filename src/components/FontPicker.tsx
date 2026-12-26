// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useState } from 'react'
import { FONT_FAMILIES } from '@shared/presets'

const GROUPS = [{ title: 'සිංහල (+ English)', sinhala: true }, { title: 'English', sinhala: false }]

/** Font chooser that draws each name in its own font. */
export const FontPicker: React.FC<{ value: string; onChange: (font: string) => void }> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false)
  const face = (f: string) => ({ fontFamily: `'${f}', 'Noto Sans Sinhala', sans-serif` })
  return (
    <div className="font-picker">
      <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
        <span className="label">Font</span>
        <button type="button" className="btn sm current" aria-expanded={open} onClick={() => setOpen(!open)}><span style={face(value)}>{value}</span><span>{open ? '▴' : '▾'}</span></button>
      </div>
      {open && <div className="font-list">
        {GROUPS.map((g) => <React.Fragment key={g.title}>
          <h4>{g.title}</h4>
          {FONT_FAMILIES.filter((f) => f.sinhala === g.sinhala).map((f) => (
            <button type="button" key={f.family} className={f.family === value ? 'active' : ''} style={face(f.family)} onClick={() => { onChange(f.family); setOpen(false) }}>
              {f.family}{g.sinhala && <small>ආයුබෝවන්</small>}
            </button>
          ))}
        </React.Fragment>)}
      </div>}
    </div>
  )
}
