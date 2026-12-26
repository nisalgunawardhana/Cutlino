import React, { useEffect, useRef, useState } from 'react'

export const Slider: React.FC<{ label: string; value: number; min: number; max: number; step?: number; def?: number; onChange: (v: number) => void; onStart?: () => void; onEnd?: () => void; unit?: string; digits?: number; /** CSS background showing what the slider does */ track?: string }> = ({
  label, value, min, max, step = 0.01, def = 0, onChange, onStart, onEnd, unit, digits, track,
}) => {
  const d = digits ?? (step >= 1 ? 0 : step >= 0.1 ? 1 : 2)
  return (
    <div className="field">
      <span className="label" title={`${label} (double-click to reset)`} onDoubleClick={() => onChange(def)}>{label}</span>
      <input type="range" style={track ? { ['--track' as string]: track } : undefined} min={min} max={max} step={step} value={value} onPointerDown={onStart} onPointerUp={onEnd}
        onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(def)} />
      <NumberInput value={value} min={min} max={max} step={step} digits={d} onChange={onChange} unit={unit} />
    </div>
  )
}

export const NumberInput: React.FC<{ value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; digits?: number; unit?: string; width?: number }> = ({ value, onChange, min, max, step, digits = 2, unit, width }) => {
  const [txt, setTxt] = useState<string | null>(null)
  const shown = txt ?? String(Number(value.toFixed(digits)))
  const commit = () => {
    if (txt === null) return
    const n = parseFloat(txt)
    setTxt(null)
    if (isFinite(n)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)))
  }
  return (
    <input className="input" style={{ height: 24, padding: '0 4px', textAlign: 'right', width }} inputMode="decimal" value={shown + (txt === null && unit ? unit : '')}
      onFocus={(e) => { setTxt(String(Number(value.toFixed(digits)))); setTimeout(() => e.target.select(), 0) }}
      onChange={(e) => setTxt(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTxt(null); (e.target as HTMLInputElement).blur() }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const s = (step ?? 0.01) * (e.shiftKey ? 10 : 1); onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value + (e.key === 'ArrowUp' ? s : -s)))) } }} step={step} />
  )
}

export const Section: React.FC<{ title: string; actions?: React.ReactNode; children: React.ReactNode }> = ({ title, actions, children }) => (
  <div className="section"><h3><span>{title}</span>{actions}</h3><div className="col" style={{ gap: 6 }}>{children}</div></div>
)

/** A section that folds away, so long panels stay easy to scan. `changed` marks it with a dot and offers `onReset`. */
export const Group: React.FC<{ title: string; open?: boolean; changed?: boolean; onReset?: () => void; children: React.ReactNode }> = ({ title, open, changed, onReset, children }) => (
  <details className="cap-group" open={open}>
    <summary>{title}{changed && <i className="group-dot" title="Changed" />}
      {changed && onReset && <button className="group-reset" onClick={(e) => { e.preventDefault(); onReset() }}>Reset</button>}
    </summary>
    <div className="col" style={{ gap: 6 }}>{children}</div>
  </details>
)

export const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label?: string }> = ({ on, onChange, label }) => (
  <div className="row" style={{ justifyContent: 'space-between', minHeight: 26 }}>
    {label && <span className="label">{label}</span>}
    <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)} />
  </div>
)

export const ColorField: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <div className="row" style={{ justifyContent: 'space-between', minHeight: 26 }}>
    <span className="label">{label}</span>
    <div className="row" style={{ gap: 6 }}>
      <input className="input" style={{ width: 78, height: 24, fontSize: 11 }} value={value} onChange={(e) => onChange(e.target.value)} />
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} />
    </div>
  </div>
)

export const Select: React.FC<{ label?: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
  <div className="row" style={{ justifyContent: 'space-between', minHeight: 26, gap: 10 }}>
    {label && <span className="label" style={{ whiteSpace: 'nowrap' }}>{label}</span>}
    <select className="select" style={{ height: 26, maxWidth: label ? 170 : undefined }} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
)

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; width?: number }> = ({ title, onClose, children, width }) => {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={width ? { width } : undefined}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}><h2 style={{ margin: 0 }}>{title}</h2><button className="btn ghost icon sm" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  )
}

export const Progress: React.FC<{ value: number }> = ({ value }) => <div className="progress"><i style={{ width: `${Math.round(value * 100)}%` }} /></div>

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  const t = useRef<number | undefined>(undefined)
  useEffect(() => { window.clearTimeout(t.current); t.current = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(t.current) }, [value, ms])
  return v
}

export const fmtBytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`)
export const fmtDur = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); const r = Math.floor(s % 60); return `${m}:${String(r).padStart(2, '0')}` }
