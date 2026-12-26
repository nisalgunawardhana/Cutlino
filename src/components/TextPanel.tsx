// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useState } from 'react'
import { defaultTextStyle, uid, type Clip, type TextAnimation, type TextStyle } from '@shared/types'
import { fitFontSize } from '@shared/textfit'
import { TEMPLATE_CATEGORIES, TEXT_ANIMATIONS, TEXT_LOOKS, TEXT_TEMPLATES, lookOf, type TemplateCategory, type TextLook, type TextTemplate } from '@shared/textLibrary'
import { useEditor } from '../store/editor'
import { ensureSfx } from '../lib/aiJobs'
import { SfxSelect } from './SfxPicker'
import { AlignGrid } from './PositionMenu'
import { Select, Slider, ToolCard } from './ui'
import { FontPicker } from './FontPicker'
import * as Ic from './icons'

/** Frame width in the 1080-reference px that text sizes are measured in. */
const refWidth = (s: { width: number; height: number }) => s.width / (Math.min(s.width, s.height) / 1080)
const textClips = () => useEditor.getState().project!.clips.filter((c) => c.type === 'text')
const lastText = () => textClips().pop()

/** Text added on top of other text gets its own track, so every layer stays visible and editable on the timeline. */
function liftIfOverlapping(id: string) {
  useEditor.getState().mutate((p) => {
    const c = p.clips.find((x) => x.id === id)!
    const clashes = (trackId: string) => p.clips.some((o) => o.id !== id && o.trackId === trackId && o.start < c.start + c.duration - 0.001 && o.start + o.duration > c.start + 0.001)
    if (!clashes(c.trackId)) return p
    // only tracks above the current one, so newer text stays in front
    const free = p.tracks.slice(p.tracks.findIndex((t) => t.id === c.trackId) + 1).find((t) => t.kind === 'video' && !t.hidden && !t.locked && !clashes(t.id))
    const trackId = free?.id ?? uid('v')
    return { ...p, tracks: free ? p.tracks : [...p.tracks, { id: trackId, kind: 'video', name: 'Text', muted: false, hidden: false, locked: false }], clips: p.clips.map((x) => (x.id === id ? { ...x, trackId } : x)) }
  })
}

/** A miniature of a text style, for cards and previews (`k` = preview px per reference px). */
function miniCss(s: TextStyle, k: number, fontSize: number): React.CSSProperties {
  const g = s.glow && !s.box ? s.glowColor ?? '#ffffff' : null
  return {
    fontFamily: `'${s.font}', 'Noto Sans Sinhala', sans-serif`, fontWeight: s.weight, fontSize, color: s.color, textTransform: s.uppercase ? 'uppercase' : 'none', lineHeight: 1.15, whiteSpace: 'pre', textAlign: s.align,
    WebkitTextStroke: s.outlineWidth ? `${Math.max(1, s.outlineWidth * k * 2)}px ${s.outlineColor}` : undefined, paintOrder: 'stroke fill',
    textShadow: g ? `0 0 4px ${g}, 0 0 10px ${g}, 0 0 18px ${g}` : s.shadow ? `0 ${Math.max(1, s.shadow * k)}px ${Math.max(2, s.shadow * k * 2)}px ${s.shadowColor}` : undefined,
    ...(s.box ? { background: s.boxColor + Math.round(s.boxOpacity * 255).toString(16).padStart(2, '0'), padding: '1px 6px', borderRadius: 4 } : {}),
  }
}

// ───────────────── templates ─────────────────
export const TEXT_DRAG_TYPE = 'application/x-virello-text'

/** Adds a text template at the playhead, optionally where it was dropped on the preview. */
export function addTextPreset(label: string, pos?: { x: number; y: number }) {
  const t = TEXT_TEMPLATES.find((q) => q.label === label)
  if (!t) return
  const s = useEditor.getState()
  const width = refWidth(s.project!.settings)
  const [first] = t.layers
  const ids: string[] = []
  s.beginTxn()
  try {
    for (const l of t.layers) {
      const style: TextStyle = { ...defaultTextStyle(), ...l.style }
      // long templates shrink to fit narrow (vertical) frames instead of wrapping mid-word
      style.size = fitFontSize(l.content, style.font, width, style.size, 0.95, style.uppercase)
      s.dispatch({ action: 'add_text', content: l.content, start: s.playhead, duration: 3, style, x: pos ? pos.x + (l.x ?? 0) - (first.x ?? 0) : l.x ?? 0, y: pos ? pos.y + l.y - first.y : l.y, animation: l.anim })
      const added = lastText()
      if (added) { liftIfOverlapping(added.id); ids.push(added.id) }
    }
  } finally { s.endTxn() }
  useEditor.getState().select(ids)
}

const TemplateCard: React.FC<{ t: TextTemplate }> = ({ t }) => (
  <button className="text-card" title="Click to add, or drag onto the preview" draggable onDragStart={(e) => { e.dataTransfer.setData(TEXT_DRAG_TYPE, t.label); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => addTextPreset(t.label)}>
    <span className="text-thumb">
      {t.layers.map((l, i) => {
        const s = { ...defaultTextStyle(), ...l.style }
        const longest = Math.max(...l.content.split('\n').map((x) => [...x].length))
        const size = Math.max(8, Math.min(t.layers.length > 1 || l.content.includes('\n') ? 15 : 26, s.size * 0.14, 210 / longest))
        return <span key={i} style={miniCss(s, 0.14, size)}>{l.content}</span>
      })}
    </span>
    <b>{t.label}</b>
  </button>
)

const Templates: React.FC = () => {
  const [cat, setCat] = useState<TemplateCategory | 'All'>('All')
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const shown = TEXT_TEMPLATES.filter((t) => (cat === 'All' || t.category === cat) && (!q || `${t.label} ${t.category} ${t.layers.map((l) => l.content).join(' ')}`.toLowerCase().includes(q)))
  return (
    <>
      <input className="input" type="search" placeholder={`Search ${TEXT_TEMPLATES.length} templates`} aria-label="Search templates" value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="chips" style={{ margin: '8px 0 10px' }}>{(['All', ...TEMPLATE_CATEGORIES] as const).map((c) => <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      {shown.length === 0 && <div className="empty">No template matches “{find}”.</div>}
      <div className="preset-grid">{shown.map((t) => <TemplateCard key={t.label} t={t} />)}</div>
      <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} title="Import PNG, JPG or WebP in Media and drag onto the preview. PNGs keep transparency." onClick={() => useEditor.getState().setWorkspace('media')}><Ic.Image size={14} />Add images &amp; logos</button>
    </>
  )
}

// ───────────────── quick title ─────────────────
const SWATCHES = ['#3b94f7', '#4fb533', '#ff3b3b', '#ffd400', '#ff3d8b', '#9b5cff', '#ff8a1f', '#ffffff', '#111111']
const QUICK_LOOKS = [['outline', 'Outline'], ['glow', 'Glow'], ['plain', 'Plain'], ['box', 'Box'], ['neon', 'Neon']] as const
type KwLook = (typeof QUICK_LOOKS)[number][0]
const PLACES = [{ value: '-0.28', label: 'Top' }, { value: '0', label: 'Middle' }, { value: '0.28', label: 'Bottom' }]
const isLight = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 190 }

function keywordStyle(text: string, look: KwLook, color: string, frameW: number, font: string): TextStyle {
  const size = fitFontSize(text, font, frameW, 420, 0.95, true)
  const k = size / 420
  const weight = ['Montserrat', 'Inter', 'Poppins', 'Noto Sans Sinhala', 'Noto Serif Sinhala', 'Oswald', 'Playfair Display'].includes(font) ? 800 : 400
  const base: TextStyle = { ...defaultTextStyle(), font, size, weight, uppercase: true, shadow: 0, outlineWidth: 0 }
  const radius = Math.round(46 * Math.max(0.4, k))
  if (look === 'outline') return { ...base, color, outlineColor: isLight(color) ? '#111111' : '#ffffff', outlineWidth: Math.max(5, Math.round(30 * k)) }
  if (look === 'glow') return { ...base, color: '#ffffff', glow: radius, glowColor: color }
  if (look === 'neon') return { ...base, color, glow: radius, glowColor: color }
  if (look === 'box') return { ...base, size: Math.round(size * 0.85), color: isLight(color) ? '#111111' : '#ffffff', box: true, boxColor: color, boxOpacity: 1 }
  return { ...base, color, shadow: 4, outlineColor: '#000000', outlineWidth: Math.max(3, Math.round(8 * k)) }
}

const QuickTitle: React.FC = () => {
  const frameW = useEditor((s) => refWidth(s.project!.settings))
  const [text, setText] = useState('')
  const [look, setLook] = useState<KwLook>('glow')
  const [color, setColor] = useState('#ff3d8b')
  const [font, setFont] = useState('Bebas Neue')
  const [anim, setAnim] = useState<TextAnimation>('pop')
  const [place, setPlace] = useState('-0.28')
  const [dur, setDur] = useState(2.5)
  const [sound, setSound] = useState('pop')
  const [busy, setBusy] = useState(false)
  const shown = text || 'Your title'
  const st = keywordStyle(shown, look, color, frameW, font)
  const longest = Math.max(1, ...shown.split('\n').map((x) => [...x].length))
  const add = async () => {
    setBusy(true)
    try {
      if (sound !== 'none') await ensureSfx()
      const e = useEditor.getState(), at = e.playhead, content = text.trim() || 'TITLE'
      e.beginTxn()
      try {
        e.dispatch({ action: 'add_text', content, start: at, duration: dur, style: keywordStyle(content, look, color, frameW, font), x: 0, y: Number(place), animation: anim })
        const added = lastText()
        if (added) liftIfOverlapping(added.id)
        if (sound !== 'none') useEditor.getState().dispatch({ action: 'add_sfx', sound, at })
        if (added) useEditor.getState().select([added.id])
      } finally { e.endTxn() }
    } catch (err) { useEditor.getState().toast('error', (err as Error).message) }
    setBusy(false)
  }
  return (
    <ToolCard icon={<Ic.Type size={15} />} title="Quick title" info="One or two big words, auto-sized to fill the width (long text shrinks). Fine-tune size, colours, glow and position afterwards in the Inspector.">
      <div className="quick-preview"><div style={{ ...miniCss(st, 0.14, Math.min(60, 420 / longest)), textAlign: 'center' }}>{shown}</div></div>
      <textarea className="input" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your title" aria-label="Title text" style={{ height: 'auto', padding: 8, resize: 'vertical' }} />
      <div className="chips">{QUICK_LOOKS.map(([id, l]) => <button key={id} className={`chip ${look === id ? 'active' : ''}`} onClick={() => setLook(id)}>{l}</button>)}</div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {SWATCHES.map((c) => <button key={c} title={c} aria-label={`Colour ${c}`} onClick={() => setColor(c)} style={{ width: 22, height: 22, borderRadius: 99, background: c, border: color === c ? '2px solid var(--accent-2)' : '1px solid var(--line-2)' }} />)}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Custom colour" style={{ width: 26, height: 22 }} />
      </div>
      <FontPicker value={font} onChange={setFont} />
      <Select label="Animation" value={anim} options={TEXT_ANIMATIONS} onChange={(v) => setAnim(v as TextAnimation)} />
      <Select label="Position" value={place} options={PLACES} onChange={setPlace} />
      <Slider label="Duration" value={dur} min={0.8} max={8} step={0.1} def={2.5} unit="s" onChange={setDur} />
      <SfxSelect label="Sound" value={sound} onChange={setSound} />
      <button className="btn primary" disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add title at playhead'}</button>
    </ToolCard>
  )
}

// ───────────────── styles ─────────────────
type Saved = { label: string; look: TextLook; font: string; weight: number }
const SAVED_KEY = 'virello.textStyles'
const loadSaved = (): Saved[] => { try { const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

/** Restyles text clips in one undo step; words, size and timing are kept. */
function restyle(ids: string[], patch: Partial<TextStyle>) {
  useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((c) => (c.text && ids.includes(c.id) ? { ...c, text: { ...c.text, style: { ...c.text.style, ...patch } } } : c)) }))
}

const Styles: React.FC<{ selected: Clip[]; all: Clip[] }> = ({ selected, all }) => {
  const [saved, setSaved] = useState(loadSaved)
  const store = (next: Saved[]) => { setSaved(next); try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)) } catch { useEditor.getState().toast('error', 'This browser would not save the style') } }
  const first = selected[0]?.text?.style
  const ids = selected.map((c) => c.id)
  const apply = (patch: Partial<TextStyle>) => {
    if (!ids.length) return useEditor.getState().toast('info', 'Select a text layer first')
    restyle(ids, patch)
  }
  const chip = (label: string, look: TextLook, font: string, weight: number) => (
    <button className="text-card" onClick={() => apply({ ...look, font, weight })}>
      <span className="text-thumb"><span style={miniCss({ ...defaultTextStyle(), ...look, font, weight }, 0.14, 24)}>Aa</span></span><b>{label}</b>
    </button>
  )
  return (
    <>
      <div className={`tool-status ${ids.length ? '' : 'warn'}`} style={{ marginBottom: 8 }}>{ids.length ? `Applies to ${ids.length === 1 ? `“${selected[0].text!.content.split('\n')[0].slice(0, 22)}”` : `${ids.length} text layers`}` : 'Select a text layer to apply a style'}</div>
      <div className="preset-grid three">{TEXT_LOOKS.map((l) => <React.Fragment key={l.label}>{chip(l.label, l.look, first?.font ?? 'Montserrat', first?.weight ?? 800)}</React.Fragment>)}</div>
      {saved.length > 0 && <>
        <div className="look-head" style={{ margin: '14px 0 8px' }}><b>My styles</b></div>
        <div className="preset-grid three">{saved.map((s, i) => (
          <div key={i} style={{ position: 'relative', display: 'grid' }}>
            {chip(s.label, s.look, s.font, s.weight)}
            <button className="text-card-remove" title={`Delete ${s.label}`} aria-label={`Delete ${s.label}`} onClick={() => store(saved.filter((_, k) => k !== i))}>✕</button>
          </div>
        ))}</div>
      </>}
      <div className="tool-actions" style={{ marginTop: 12 }}>
        <button className="btn sm" disabled={!first} onClick={() => first && store([...saved, { label: `Style ${saved.length + 1}`, look: lookOf(first), font: first.font, weight: first.weight }])}>Save my style</button>
        <button className="btn sm" disabled={!first || all.length < 2} title="Give every text layer the same colours, effects and font as the selected one" onClick={() => first && restyle(all.map((c) => c.id), { ...lookOf(first), font: first.font, weight: first.weight })}>Apply to all text</button>
      </div>
    </>
  )
}

// ───────────────── layers ─────────────────
const setContent = (id: string, content: string) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id && c.text ? { ...c, name: content.slice(0, 24), text: { ...c.text, content } } : c)) }))

const Layers: React.FC<{ all: Clip[] }> = ({ all }) => {
  const selection = useEditor((s) => s.selection)
  const d = useEditor((s) => s.dispatch)
  const open = (c: Clip) => { useEditor.getState().select([c.id]); useEditor.getState().seek(c.start + Math.min(0.5, c.duration / 2)) }
  if (!all.length) return <div className="empty">No text yet. Add a template or a quick title.</div>
  return (
    <>
      {[...all].sort((a, b) => a.start - b.start).map((c) => {
        const on = selection.includes(c.id)
        return (
          <div key={c.id} className={`text-layer ${on ? 'active' : ''}`}>
            <div className="row" style={{ gap: 2 }}>
              <button className="text-layer-time" title="Go to this text" onClick={() => open(c)}>{c.start.toFixed(1)}s · {c.duration.toFixed(1)}s</button>
              <button className="btn ghost sm icon" title="Duplicate" aria-label="Duplicate" onClick={() => d({ action: 'duplicate', target: c.id })}><Ic.Copy size={13} /></button>
              <button className="btn ghost sm icon danger" title="Delete" aria-label="Delete" onClick={() => d({ action: 'delete', target: c.id })}><Ic.Trash size={13} /></button>
            </div>
            <textarea className="textarea" aria-label="Text" rows={Math.min(4, c.text!.content.split('\n').length)} value={c.text!.content} onFocus={() => !on && open(c)} onChange={(e) => setContent(c.id, e.target.value)} />
            {on && <Select label="Animation" value={c.text!.animation} options={TEXT_ANIMATIONS} onChange={(v) => useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((x) => (x.id === c.id && x.text ? { ...x, text: { ...x.text, animation: v as TextAnimation } } : x)) }))} />}
          </div>
        )
      })}
      {all.some((c) => selection.includes(c.id)) && <details className="cap-group"><summary>Position</summary><AlignGrid /></details>}
    </>
  )
}

type Tab = 'templates' | 'quick' | 'styles' | 'layers'
const TABS: [Tab, string][] = [['templates', 'Templates'], ['quick', 'Quick title'], ['styles', 'Styles'], ['layers', 'Layers']]

export const TextPanel: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const [tab, setTab] = useState<Tab>('templates')
  const all = project.clips.filter((c) => c.type === 'text' && c.text)
  return (
    <>
      <div className="panel-head"><h2>Text &amp; graphics</h2></div>
      <div className="tabs cap-tabs">{TABS.map(([t, label]) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}{t === 'layers' && all.length > 0 && <span className="badge" style={{ marginLeft: 4 }}>{all.length}</span>}</button>)}</div>
      <div className="panel-body cap-panel">
        {tab === 'templates' ? <Templates />
          : tab === 'quick' ? <QuickTitle />
          : tab === 'styles' ? <Styles selected={all.filter((c) => selection.includes(c.id))} all={all} />
          : <Layers all={all} />}
      </div>
    </>
  )
}
