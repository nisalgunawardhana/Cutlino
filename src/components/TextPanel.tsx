import React, { useState } from 'react'
import { defaultTextStyle, type TextStyle } from '@shared/types'
import { fitFontSize } from '@shared/textfit'
import { useEditor } from '../store/editor'
import { ensureSfx } from '../lib/aiJobs'
import { SfxSelect } from './SfxPicker'
import { Section, Select, Slider } from './ui'

// ───────── big keyword titles (GIVEAWAY / LINKEDIN / PREMIUM style) ─────────
const SWATCHES = ['#3b94f7', '#4fb533', '#ff3b3b', '#ffd400', '#ff3d8b', '#9b5cff', '#ff8a1f', '#ffffff', '#111111']
type KwLook = 'outline' | 'glow' | 'plain'
const isLight = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 190 }

function keywordStyle(text: string, look: KwLook, color: string, frameW: number): TextStyle {
  const size = fitFontSize(text, 'Bebas Neue', frameW, 420, 0.95, true)
  const k = size / 420
  const base: TextStyle = { ...defaultTextStyle(), font: 'Bebas Neue', size, weight: 400, uppercase: true, shadow: 0, outlineWidth: 0 }
  if (look === 'outline') return { ...base, color, outlineColor: isLight(color) ? '#111111' : '#ffffff', outlineWidth: Math.max(5, Math.round(30 * k)) }
  if (look === 'glow') return { ...base, color: '#ffffff', glow: Math.round(46 * Math.max(0.4, k)), glowColor: color }
  return { ...base, color, shadow: 4, outlineColor: '#000000', outlineWidth: Math.max(3, Math.round(8 * k)) }
}

const KeywordTitle: React.FC = () => {
  const frameW = useEditor((s) => s.project!.settings.width / (Math.min(s.project!.settings.width, s.project!.settings.height) / 1080))
  const [text, setText] = useState('GIVEAWAY')
  const [look, setLook] = useState<KwLook>('glow')
  const [color, setColor] = useState('#ff3d8b')
  const [anim, setAnim] = useState<'pop' | 'fade' | 'slide-up' | 'typewriter' | 'none'>('pop')
  const [dur, setDur] = useState(2.5)
  const [sound, setSound] = useState('pop')
  const [busy, setBusy] = useState(false)
  const st = keywordStyle(text || ' ', look, color, frameW)
  const css: React.CSSProperties = {
    fontFamily: "'Bebas Neue', sans-serif", fontSize: Math.min(70, st.size * 0.2), color: st.color, textTransform: 'uppercase', lineHeight: 1.05, textAlign: 'center', whiteSpace: 'pre-wrap',
    WebkitTextStroke: st.outlineWidth ? `${st.outlineWidth * 0.2}px ${st.outlineColor}` : undefined, paintOrder: 'stroke fill',
    textShadow: look === 'glow' ? `0 0 6px ${color}, 0 0 14px ${color}, 0 0 28px ${color}` : st.shadow ? '0 2px 4px rgba(0,0,0,.6)' : undefined,
  }
  const add = async () => {
    setBusy(true)
    try {
      if (sound !== 'none') await ensureSfx()
      const e = useEditor.getState(), at = e.playhead
      e.beginTxn()
      try {
        e.dispatch({ action: 'add_text', content: text.trim() || 'TITLE', start: at, duration: dur, style: keywordStyle(text.trim() || 'TITLE', look, color, frameW), x: 0, y: -0.28, animation: anim })
        const added = useEditor.getState().project!.clips.filter((c) => c.type === 'text').pop()
        if (sound !== 'none') useEditor.getState().dispatch({ action: 'add_sfx', sound, at })
        if (added) useEditor.getState().select([added.id])
      } finally { e.endTxn() }
    } catch (err) { useEditor.getState().toast('error', (err as Error).message) }
    setBusy(false)
  }
  return (
    <Section title="Big keyword title">
      <div style={{ background: look === 'glow' ? '#c98a96' : '#c9b08a', borderRadius: 8, padding: '10px 6px', minHeight: 64, display: 'grid', placeItems: 'center', overflow: 'hidden' }}><div style={css}>{text || ' '}</div></div>
      <textarea className="input" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="One or two big words" style={{ height: 'auto', padding: 8, resize: 'vertical' }} />
      <div className="chips">{([['outline', 'Outline'], ['glow', 'Glow'], ['plain', 'Plain']] as const).map(([id, l]) => <button key={id} className={`chip ${look === id ? 'active' : ''}`} onClick={() => setLook(id)}>{l}</button>)}</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {SWATCHES.map((c) => <button key={c} title={c} onClick={() => setColor(c)} style={{ width: 24, height: 24, borderRadius: 99, background: c, border: color === c ? '2px solid var(--accent-2)' : '1px solid var(--line-2)' }} />)}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Custom colour" style={{ width: 28, height: 24 }} />
      </div>
      <Select label="Animation" value={anim} onChange={(v) => setAnim(v as typeof anim)} options={[{ value: 'pop', label: 'Pop' }, { value: 'fade', label: 'Fade' }, { value: 'slide-up', label: 'Slide up' }, { value: 'typewriter', label: 'Typewriter' }, { value: 'none', label: 'None' }]} />
      <Slider label="Duration" value={dur} min={0.8} max={8} step={0.1} def={2.5} unit="s" onChange={setDur} />
      <SfxSelect label="Sound" value={sound} onChange={setSound} />
      <button className="btn primary" disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add title at playhead'}</button>
      <div className="faint" style={{ fontSize: 11 }}>Bebas Neue, auto-sized to fill the width (long text shrinks). Edit size, colours, glow and position afterwards in the Inspector.</div>
    </Section>
  )
}


const PRESETS = [
  { label: 'Big title', content: 'Your Title', y: 0, style: { size: 130, weight: 900, font: 'Montserrat', outlineWidth: 6 }, anim: 'pop' as const },
  { label: 'Subtitle', content: 'A supporting line', y: 0.12, style: { size: 64, weight: 500, font: 'Inter', outlineWidth: 3 }, anim: 'fade' as const },
  { label: 'Lower third', content: 'Name Surname\nRole · Company', y: 0.32, style: { size: 54, weight: 700, font: 'Poppins', box: true, boxOpacity: 0.65, outlineWidth: 0, shadow: 0, align: 'left' as const }, anim: 'slide-up' as const, x: -0.18 },
  { label: 'Glow title', content: 'GIVEAWAY', y: -0.3, style: { size: 270, weight: 400, font: 'Bebas Neue', outlineWidth: 0, shadow: 0, uppercase: true, glow: 46, glowColor: '#ff3d8b' }, anim: 'pop' as const },
  { label: 'Impact', content: 'WAIT FOR IT', y: -0.05, style: { size: 150, weight: 400, font: 'Anton', color: '#ffe600', outlineWidth: 8, uppercase: true }, anim: 'pop' as const },
  { label: 'සිංහල title', content: 'ඔබගේ මාතෘකාව', y: 0, style: { size: 110, weight: 800, font: 'Noto Sans Sinhala', outlineWidth: 6 }, anim: 'fade' as const },
  { label: 'Typewriter', content: 'Once upon a time…', y: 0.25, style: { size: 70, weight: 600, font: 'Inter' }, anim: 'typewriter' as const },
]

export const TEXT_DRAG_TYPE = 'application/x-virello-text'

/** Adds a text preset at the playhead, optionally where it was dropped on the preview. */
export function addTextPreset(label: string, pos?: { x: number; y: number }) {
  const p = PRESETS.find((q) => q.label === label)
  if (!p) return
  const s = useEditor.getState()
  s.dispatch({ action: 'add_text', content: p.content, start: s.playhead, duration: 3, style: { ...defaultTextStyle(), ...p.style }, y: pos?.y ?? p.y, x: pos?.x ?? (p as { x?: number }).x ?? 0, animation: p.anim })
  const added = useEditor.getState().project!.clips.filter((c) => c.type === 'text').pop()
  if (added) useEditor.getState().select([added.id])
}

export const TextPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const texts = project.clips.filter((c) => c.type === 'text')
  return (
    <>
      <div className="panel-head"><h2>Text &amp; graphics</h2></div>
      <div className="panel-body">
        <KeywordTitle />
        <div className="section"><h3>Add text at playhead</h3>
          <div className="preset-grid">
            {PRESETS.map((p) => (
              <button key={p.label} className="preset" title="Click to add, or drag onto the preview" draggable onDragStart={(e) => { e.dataTransfer.setData(TEXT_DRAG_TYPE, p.label); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => addTextPreset(p.label)}><b style={{ fontFamily: `'${p.style.font}', 'Noto Sans Sinhala'` }}>{p.label}</b><span>{p.content.split('\n')[0]}</span></button>
            ))}
          </div>
        </div>
        <div className="section"><h3>Text layers</h3>
          {texts.length === 0 && <div className="empty">No text yet. Pick a style above, then edit it in the inspector.</div>}
          {texts.map((c) => (
            <button key={c.id} className={`preset ${selection.includes(c.id) ? 'active' : ''}`} style={{ marginBottom: 6, width: '100%' }} onClick={() => { useEditor.getState().select([c.id]); useEditor.getState().seek(c.start + 0.01) }}>
              <b style={{ fontFamily: `'${c.text!.style.font}', 'Noto Sans Sinhala'` }}>{c.text!.content.split('\n')[0]}</b><span>{c.start.toFixed(1)}s · {c.duration.toFixed(1)}s</span>
            </button>
          ))}
        </div>
        <div className="section"><h3>Images &amp; logos</h3>
          <div className="note">Import PNG/JPG/WebP in <b>Media</b> and drag them onto the preview — drag to move, pull a corner to resize, and use <b>Position</b> to centre. PNGs keep transparency.</div>
        </div>
      </div>
    </>
  )
}
