import React, { useEffect, useState } from 'react'
import { SFX } from '@shared/sfx'
import { useEditor } from '../store/editor'
import { ensureSfx, previewSfx } from '../lib/aiJobs'
import { Section, Select } from './ui'

/** Dropdown of sound effects (+ “None”) with a ▶ audition button. */
export const SfxSelect: React.FC<{ label?: string; value: string; onChange: (v: string) => void; allowNone?: boolean }> = ({ label = 'Sound', value, onChange, allowNone = true }) => (
  <div className="row" style={{ gap: 6, alignItems: 'center' }}>
    <div className="grow"><Select label={label} value={value} onChange={onChange} options={[...(allowNone ? [{ value: 'none', label: 'None' }] : []), ...SFX.map((s) => ({ value: s.id, label: s.label }))]} /></div>
    <button className="btn sm icon" title="Play sound" disabled={value === 'none'} onClick={() => void previewSfx(value)}>▶</button>
  </div>
)

/** Audio-panel library: audition each effect and drop it at the playhead. */
export const SfxLibrary: React.FC = () => {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => { ensureSfx().then(() => setState('ready')).catch(() => setState('error')) }, [])
  const toast = useEditor((s) => s.toast)
  return (
    <Section title="Sound effects">
      {state === 'error' && <div className="note err">Couldn’t prepare the sound effects (is FFmpeg available on the server?).</div>}
      <div className="faint" style={{ fontSize: 11 }}>Generated locally by FFmpeg — no downloads, no licences. They play in the preview and mix into the export. Each lands on a dedicated <b>SFX</b> track.</div>
      {SFX.map((s) => (
        <div key={s.id} className="row" style={{ background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: 6, padding: '5px 8px', gap: 6 }}>
          <button className="btn sm icon" disabled={state !== 'ready'} title="Play" onClick={() => void previewSfx(s.id)}>▶</button>
          <div className="grow" style={{ minWidth: 0 }}><b style={{ fontSize: 12 }}>{s.label}</b><div className="faint" style={{ fontSize: 10.5, lineHeight: 1.3 }}>{s.description}</div></div>
          <button className="btn sm" disabled={state !== 'ready'} title="Add at the playhead (the hit lands on the playhead)" onClick={() => { const e = useEditor.getState(); e.dispatch({ action: 'add_sfx', sound: s.id, at: e.playhead }); toast('success', `${s.label} added at ${e.playhead.toFixed(1)}s`) }}>Add</button>
        </div>
      ))}
    </Section>
  )
}
