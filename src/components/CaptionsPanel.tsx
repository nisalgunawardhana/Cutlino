import React, { useEffect, useRef, useState } from 'react'
import type { CaptionStyle, CaptionTrack, Cue } from '@shared/types'
import { uid } from '@shared/types'
import { CAPTION_PRESETS, FONT_FAMILIES, defaultCaptionStyle, type CaptionPreset } from '@shared/presets'
import { LANGUAGES, mergeCues, parseSubtitles, splitCue, toSRT, toVTT } from '@shared/captions'
import { fmtTime, projectDuration } from '@shared/timeline'
import { api } from '../api'
import { useEditor } from '../store/editor'
import { generateCaptions } from '../lib/aiJobs'
import { CaptionLayer, EmojiLayer } from '../composition/Composition'
import { missingSubjects, subjectWindows } from '@shared/behind'
import { CAPTION_DRAG_TYPE, applyCaptionPreset } from '../lib/captionStyle'
import { redoCutout } from '../lib/autoCutout'
import { CutStatus } from './CutStatus'
import { ColorField, Group, NumberInput, Section, Select, Slider, Toggle } from './ui'
import { EmojiButton, PolishTools, WordEditor } from './TranscriptTools'
import * as Ic from './icons'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
const setCaptions = (fn: (c: CaptionTrack) => CaptionTrack) => useEditor.getState().mutate((p) => (p.captions ? { ...p, captions: fn(p.captions) } : p))

type Tab = 'transcript' | 'templates' | 'design' | 'words' | 'polish'
const TABS: { id: Tab; label: string; always?: boolean }[] = [
  { id: 'transcript', label: 'Text', always: true }, { id: 'templates', label: 'Templates', always: true }, { id: 'design', label: 'Design', always: true },
  { id: 'words', label: 'Cut' }, { id: 'polish', label: 'Polish' },
]

export const CaptionsPanel: React.FC = () => {
  const captions = useEditor((s) => s.project!.captions)
  const [tab, setTab] = useState<Tab>('transcript')
  return (
    <>
      <div className="panel-head"><h2>Captions</h2>
        {captions && <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost" title="Show / hide on video" onClick={() => setCaptions((c) => ({ ...c, visible: !c.visible }))}>{captions.visible ? <Ic.Eye size={14} /> : <Ic.EyeOff size={14} />}</button>
          <button className="btn sm ghost danger" onClick={() => { if (confirm('Delete all captions?')) useEditor.getState().mutate((p) => ({ ...p, captions: null })) }}>Clear</button>
        </div>}
      </div>
      {captions && <div className="tabs cap-tabs">{TABS.filter((t) => captions.cues.length > 0 || t.always).map((t) => <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{captions.cues.length === 0 && t.id === 'transcript' ? 'Generate' : t.label}</button>)}</div>}
      <div className="panel-body cap-panel">
        {!captions ? <Generate />
          : tab === 'templates' ? <Templates style={captions.style} />
          : tab === 'design' ? <Design style={captions.style} />
          : captions.cues.length === 0 ? <Generate />
          : tab === 'words' ? <WordEditor captions={captions} /> : tab === 'polish' ? <PolishTools captions={captions} /> : <Transcript captions={captions} />}
      </div>
    </>
  )
}

// ───────────────── generate ─────────────────
const Generate: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [lang, setLang] = useState('auto')
  const [provider, setProvider] = useState('auto')
  const [providers, setProviders] = useState<{ id: string; label: string; available: boolean; note: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState<'all' | 'selected'>('all')
  const [verbatim, setVerbatim] = useState(false)
  const selection = useEditor((s) => s.selection)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { api.ai.providers().then(setProviders).catch(() => {}) }, [])
  const cur = providers.find((p) => p.id === provider)
  const firstAvail = providers.find((p) => p.available)
  const go = async (range?: { start: number; end: number }) => {
    setBusy(true)
    try { await generateCaptions({ language: lang, provider, clipIds: scope === 'selected' && selection.length ? selection : undefined, range, verbatim }) }
    catch (e) { useEditor.getState().toast('error', (e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      {!compact && <div className="note">Auto-captions transcribe the audio of your timeline clips (trims and speed changes respected). <b>Sinhala and English</b> are supported, including mixed speech — Sinhala is never transliterated or translated.</div>}
      <Select label="Language" value={lang} options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} onChange={setLang} />
      <Select label="Engine" value={provider} options={[{ value: 'auto', label: `Auto${firstAvail ? ` (${firstAvail.label})` : ''}` }, ...providers.map((p) => ({ value: p.id, label: `${p.label}${p.available ? '' : ' — not configured'}` }))]} onChange={setProvider} />
      {cur && <div className={`note ${cur.available ? '' : 'warn'}`}>{cur.note}</div>}
      {providers.length > 0 && !firstAvail && <div className="note warn">No transcription engine is configured. Add <span className="kbd">GEMINI_API_KEY</span> (recommended for Sinhala) or <span className="kbd">OPENAI_API_KEY</span> to <span className="kbd">.env</span> and restart the server, or set up whisper.cpp for offline use.</div>}
      <Toggle label="Keep filler words (um, uh…)" on={verbatim} onChange={setVerbatim} />
      {verbatim && <div className="faint" style={{ fontSize: 11 }}>Writes down every hesitation exactly as spoken so the <b>Polish → Filler words</b> tool can find and cut them. Turn it off for clean subtitles.</div>}
      <Select label="Transcribe" value={scope} options={[{ value: 'all', label: 'All speech clips' }, { value: 'selected', label: `Selected clips (${selection.length})` }]} onChange={(v) => setScope(v as 'all' | 'selected')} />
      <button className="btn primary" disabled={busy || (providers.length > 0 && !firstAvail && provider === 'auto')} onClick={() => go()}><Ic.Captions size={14} />{busy ? 'Working…' : 'Generate captions'}</button>
      {!compact && <>
        <hr className="sep" />
        <div className="row"><button className="btn sm" onClick={() => file.current?.click()}>Import .srt / .vtt</button>
          <button className="btn sm" onClick={() => { const at = useEditor.getState().playhead; useEditor.getState().mutate((p) => ({ ...p, captions: { language: lang === 'auto' ? 'en' : lang, provider: null, visible: true, style: defaultCaptionStyle(), cues: [{ id: uid('cue'), start: at, end: at + 2, text: 'New caption' }] } })) }}>Write manually</button></div>
        <input ref={file} type="file" hidden accept=".srt,.vtt,text/vtt" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''
          if (!f) return
          const cues = parseSubtitles(await f.text())
          if (!cues.length) return useEditor.getState().toast('error', 'No cues found in that file')
          useEditor.getState().mutate((p) => ({ ...p, captions: { language: lang === 'auto' ? 'en' : lang, provider: 'import', visible: true, style: p.captions?.style ?? defaultCaptionStyle(), cues } }))
        }} />
      </>}
    </div>
  )
}

// ───────────────── transcript editor ─────────────────
const Transcript: React.FC<{ captions: CaptionTrack }> = ({ captions }) => {
  const playhead = useEditor((s) => s.playhead)
  const selected = useEditor((s) => s.selectedCue)
  const [regen, setRegen] = useState(false)
  const [find, setFind] = useState(''), [repl, setRepl] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const cues = captions.cues
  const activeId = cues.find((c) => playhead >= c.start && playhead < c.end)?.id

  useEffect(() => {
    const id = selected ?? activeId
    if (id) listRef.current?.querySelector(`[data-cue="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeId, selected])

  const upd = (id: string, patch: Partial<Cue>) => setCaptions((c) => ({ ...c, cues: c.cues.map((q) => (q.id === id ? { ...q, ...patch, ...(patch.text !== undefined ? { words: undefined } : {}) } : q)) }))
  const sel = cues.find((c) => c.id === selected)

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <span className="badge ok">{cues.length} cues</span><span className="badge">{captions.language}</span>{captions.provider && <span className="badge">{captions.provider}</span>}{captions.wordTiming && <span className={`badge ${captions.wordTiming === 'word' ? 'ok' : 'warn'}`} title={captions.wordTiming === 'word' ? 'Measured word timings' : 'Word timings are spread evenly inside each phrase'}>{captions.wordTiming === 'word' ? 'word timing' : 'estimated words'}</span>}
        <div className="grow" />
        <button className="btn sm" onClick={() => { const dl = (n: string, t: string, m: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: m })); a.download = n; a.click() }; dl('captions.srt', toSRT(cues), 'application/x-subrip') }}>.srt</button>
        <button className="btn sm" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toVTT(cues)], { type: 'text/vtt' })); a.download = 'captions.vtt'; a.click() }}>.vtt</button>
      </div>
      <div className="cap-actions">
        <button className="btn sm" onClick={() => { const at = useEditor.getState().playhead; const id = uid('cue'); setCaptions((c) => ({ ...c, cues: [...c.cues, { id, start: at, end: Math.min(at + 2, projectDuration(useEditor.getState().project!) || at + 2), text: 'New caption' }].sort((a, b) => a.start - b.start) })); useEditor.setState({ selectedCue: id }) }}><Ic.Plus size={12} />Add</button>
        <button className="btn sm" disabled={!sel} onClick={() => { const pair = sel && splitCue(sel, playhead); if (pair) setCaptions((c) => ({ ...c, cues: c.cues.flatMap((q) => (q.id === sel!.id ? pair : [q])) })) }} title="Split the selected caption at the playhead">Split</button>
        <button className="btn sm" disabled={!sel} onClick={() => { const i = cues.findIndex((q) => q.id === sel?.id); if (i >= 0 && i < cues.length - 1) setCaptions((c) => ({ ...c, cues: c.cues.filter((q) => q.id !== cues[i + 1].id).map((q) => (q.id === sel!.id ? mergeCues(q, cues[i + 1]) : q)) })) }} title="Join the selected caption with the next one">Merge</button>
        <button className="btn sm danger" disabled={!sel} onClick={() => { setCaptions((c) => ({ ...c, cues: c.cues.filter((q) => q.id !== sel!.id) })); useEditor.setState({ selectedCue: null }) }}>Delete</button>
        <button className="btn sm wide" disabled={!sel || regen} title="Re-run transcription for just this section" onClick={async () => {
          if (!sel) return
          setRegen(true)
          try { await generateCaptions({ language: captions.language === 'mixed' ? 'mixed' : captions.language === 'si' || captions.language === 'en' ? captions.language : 'auto', provider: captions.provider && captions.provider !== 'import' ? captions.provider : 'auto', range: { start: Math.max(0, sel.start - 0.1), end: sel.end + 0.1 } }) }
          catch (e) { useEditor.getState().toast('error', (e as Error).message) }
          setRegen(false)
        }}>{regen ? 'Regenerating…' : 'Regenerate selected section'}</button>
      </div>
      <div className="row"><input className="input" placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} /><input className="input" placeholder="Replace" value={repl} onChange={(e) => setRepl(e.target.value)} />
        <button className="btn sm" disabled={!find} onClick={() => setCaptions((c) => ({ ...c, cues: c.cues.map((q) => (q.text.includes(find) ? { ...q, text: q.text.split(find).join(repl), words: undefined } : q)) }))}>Replace all</button></div>
      <div ref={listRef}>
        {cues.map((q) => (
          <div key={q.id} data-cue={q.id} className={`cue-row ${selected === q.id ? 'selected' : ''}`} style={q.id === activeId && selected !== q.id ? { borderColor: 'var(--pink)' } : undefined} onClick={() => useEditor.setState({ selectedCue: q.id })}>
            <div className="cue-head">
              <button className="btn ghost sm" title="Jump to start" onClick={() => useEditor.getState().seek(q.start)}>▶</button>
              <NumberInput value={q.start} min={0} step={0.05} digits={2} width={58} onChange={(v) => upd(q.id, { start: Math.min(v, q.end - 0.1) })} />
              <span className="faint">→</span>
              <NumberInput value={q.end} min={0} step={0.05} digits={2} width={58} onChange={(v) => upd(q.id, { end: Math.max(v, q.start + 0.1) })} />
              <div className="grow" />
              <EmojiButton cue={q} />
            </div>
            <textarea rows={Math.max(1, Math.ceil(q.text.length / 34))} value={q.text} spellCheck lang={captions.language === 'si' ? 'si' : undefined} style={{ fontFamily: "'Inter', 'Noto Sans Sinhala', sans-serif" }}
              onFocus={() => { useEditor.getState().beginTxn(); useEditor.setState({ selectedCue: q.id }) }} onBlur={() => useEditor.getState().endTxn()} onChange={(e) => upd(q.id, { text: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="faint" style={{ fontSize: 11 }}>Double-click a caption on the preview to edit it there. Drag captions on the timeline to retime them. Current position {fmtTime(playhead)}.</div>
    </div>
  )
}

// ───────────────── style ─────────────────
const FONT_OPTS = FONT_FAMILIES.map((f) => ({ value: f.family, label: f.family + (f.sinhala ? ' (සිංහල)' : '') }))
const CATS = ['All', 'Behind me', 'Modern', 'Viral', 'Colour tags', 'Glow', 'Clean', 'Sinhala'] as const
const SINHALA_FONTS = new Set(FONT_FAMILIES.filter((f) => f.sinhala).map((f) => f.family))
const catOf = (p: CaptionPreset): (typeof CATS)[number] => {
  const st = p.style
  if (st.behind) return 'Behind me'
  if (p.id.startsWith('modern-')) return 'Modern'
  if (SINHALA_FONTS.has(st.font)) return 'Sinhala'
  if (st.box && st.boxOpacity > 0.15 && st.boxColor.toLowerCase() !== '#000000') return 'Colour tags'
  if ((st.glow ?? 0) > 0) return 'Glow'
  if (st.animation === 'word-highlight' || st.animation === 'karaoke' || st.animation === 'word-by-word' || st.animation === 'pop') return 'Viral'
  return 'Clean'
}
/** A preset button that previews the style (font, colours, box, glow) on a mid-tone swatch. */
const PresetChip: React.FC<{ p: CaptionPreset; active: boolean }> = ({ p, active }) => {
  const st = p.style
  const hex = (c: string, a: number) => { const m = c.match(/^#([0-9a-f]{6})/i); if (!m) return c; const n = parseInt(m[1], 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})` }
  const glow = (st.glow ?? 0) > 0 && !st.box ? [0.35, 0.8, 1.6].map((k) => `0 0 ${Math.round(st.glow! * 0.22 * k)}px ${st.glowColor ?? '#fff'}`).join(',') : ''
  const css: React.CSSProperties = {
    fontFamily: `'${st.font}', 'Noto Sans Sinhala'`, fontSize: 15, fontWeight: st.weight >= 700 ? 800 : st.weight, color: st.color, textTransform: st.uppercase ? 'uppercase' : 'none', letterSpacing: (st.letterSpacing ?? 0) * 0.12,
    WebkitTextStroke: st.outlineWidth > 0 ? `${Math.min(2, st.outlineWidth * 0.3)}px ${st.outlineColor}` : undefined, paintOrder: 'stroke fill',
    background: st.box ? hex(st.boxColor, st.boxOpacity) : undefined, padding: st.box ? '2px 8px' : undefined, borderRadius: st.box ? 5 : undefined,
    textShadow: glow || (st.shadow > 0 ? `0 ${Math.min(3, st.shadow * 0.4)}px ${Math.min(4, st.shadow)}px ${hex(st.shadowColor ?? '#000000', 0.7)}` : undefined), whiteSpace: 'nowrap',
  }
  return (
    <button className={`preset ${active ? 'active' : ''}`} title="Click to use, or drag onto the preview to place it" draggable onDragStart={(e) => { e.dataTransfer.setData(CAPTION_DRAG_TYPE, p.id); e.dataTransfer.effectAllowed = 'copy' }} onClick={() => applyCaptionPreset(p.id)} style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ background: 'linear-gradient(135deg,#6b7280,#374151)', height: 46, display: 'grid', placeItems: 'center' }}><span style={css}>{SINHALA_FONTS.has(st.font) ? 'සුබ දවසක්' : 'Caption'}</span></div>
      <span style={{ padding: '4px 8px', margin: 0 }}>{p.label}</span>
    </button>
  )
}

const BACKDROPS = [['Dark', 'linear-gradient(135deg,#2a2d44,#12141f)'], ['Light', 'linear-gradient(135deg,#f3f4f6,#cbd5e1)'], ['Warm', 'linear-gradient(135deg,#f59e0b,#7c2d12)'], ['Cool', 'linear-gradient(135deg,#38bdf8,#1e3a8a)']] as const

/** Captions behind the speaker: on/off, outline, and the cut-out it needs. */
const BehindCard: React.FC<{ style: CaptionStyle }> = ({ style: s }) => {
  const project = useEditor((st) => st.project!)
  const set = (behind: CaptionStyle['behind']) => useEditor.getState().dispatch({ action: 'set_caption_style', settings: { behind } })
  const on = !!s.behind
  const windows = on ? subjectWindows(project) : []
  return (
    <div className="cap-card">
      <Toggle label="Behind me" on={on} onChange={(v) => set(v ? { outline: 8, color: '#ffffff' } : undefined)} />
      <div className="faint">Puts the captions behind the person in the main video.</div>
      {on && <>
        {!windows.length && <div className="note warn">No main video plays while the captions are on screen.</div>}
        <CutStatus />
        {windows.length > 0 && missingSubjects(project).length === 0 && <button className="btn sm" title="Cuts you out again with the latest model" onClick={redoCutout}>Redo cut-out</button>}
        <Slider label="Outline" value={s.behind!.outline} min={0} max={30} step={1} def={8} onChange={(outline) => set({ ...s.behind!, outline })} {...txn} />
        <ColorField label="Outline colour" value={s.behind!.color} onChange={(color) => set({ ...s.behind!, color })} />
      </>}
    </div>
  )
}

const Templates: React.FC<{ style: CaptionStyle }> = ({ style: s }) => {
  const [cat, setCat] = useState<(typeof CATS)[number]>('All')
  // newest styles first
  const list = [...CAPTION_PRESETS].sort((a, b) => Number(['Behind me', 'Modern'].includes(catOf(b))) - Number(['Behind me', 'Modern'].includes(catOf(a)))).filter((p) => cat === 'All' || catOf(p) === cat)
  return (
    <div className="col" style={{ gap: 10 }}>
      <BehindCard style={s} />
      <div className="chips">{CATS.map((c) => <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div>
      <div className="preset-grid">{list.map((p) => <PresetChip key={p.id} p={p} active={s.preset === p.id} />)}</div>
      <div className="faint" style={{ fontSize: 11 }}>Click a template to use it, or drag it onto the preview to place it.</div>
    </div>
  )
}

const PLACES = [['Top', 0.2], ['Middle', 0.56], ['Bottom', 0.88]] as const

const Design: React.FC<{ style: CaptionStyle }> = ({ style: s }) => {
  const [backdrop, setBackdrop] = useState(0)
  const set = (patch: Partial<CaptionStyle>) => useEditor.getState().dispatch({ action: 'set_caption_style', settings: patch })
  const preview: CaptionTrack = { language: 'en', provider: null, visible: true, style: s, cues: [{ id: 'x', start: 0, end: 100, text: 'Hello everyone — සුබ දවසක් මිත්‍රවරුනි', emoji: '🔥', words: ['Hello', 'everyone', '—', 'සුබ', 'දවසක්', 'මිත්‍රවරුනි'].map((text, i) => ({ text, start: i, end: i + 1, key: text === 'everyone' })) }] }
  return (
    <>
      <Section title="Live sample">
        <div style={{ position: 'relative', aspectRatio: '16/9', background: BACKDROPS[backdrop][1], borderRadius: 8, overflow: 'hidden' }}>
          <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, transform: 'scale(var(--sc))', transformOrigin: '0 0' }} ref={(el) => { if (el?.parentElement) el.style.setProperty('--sc', String(el.parentElement.clientWidth / 1920)) }}>
            <CaptionLayer captions={preview} W={1920} H={1080} t={0.5} />
            <EmojiLayer captions={preview} W={1920} H={1080} t={0.5} />
          </div>
        </div>
        <div className="chips">{BACKDROPS.map(([l], i) => <button key={l} className={`chip ${backdrop === i ? 'active' : ''}`} onClick={() => setBackdrop(i)}>{l}</button>)}</div>
        <div className="faint" style={{ fontSize: 11 }}>English and Sinhala sample. The preview window shows the real result.</div>
      </Section>
      <Group title="Position" open>
        <div className="cap-actions three">{PLACES.map(([label, y]) => <button key={label} className={`btn sm ${Math.abs(s.positionY - y) < 0.005 && !s.positionX ? 'active' : ''}`} onClick={() => set({ positionY: y, positionX: 0 })}>{label}</button>)}</div>
        <div className="faint" style={{ fontSize: 11 }}>Or drag the captions on the preview. Pull a corner to resize them.</div>
      </Group>
      <Group title="Text" open>
        <Select label="Font" value={s.font} options={FONT_OPTS} onChange={(v) => set({ font: v })} />
        <Slider label="Size" value={s.size} min={20} max={300} step={1} def={54} onChange={(v) => set({ size: v })} {...txn} />
        <Slider label="Weight" value={s.weight} min={300} max={900} step={100} def={600} onChange={(v) => set({ weight: v })} {...txn} />
        <Slider label="Line spacing" value={s.lineSpacing} min={0.8} max={2} step={0.05} def={1.1} onChange={(v) => set({ lineSpacing: v })} {...txn} />
        <Slider label="Words / line" value={s.maxWordsPerLine} min={1} max={12} step={1} def={7} onChange={(v) => set({ maxWordsPerLine: v })} {...txn} />
        <Slider label="Max lines" value={s.maxLines} min={1} max={3} step={1} def={2} onChange={(v) => set({ maxLines: v })} {...txn} />
        <Slider label="Letter spacing" value={s.letterSpacing ?? 0} min={-3} max={20} step={0.5} def={0} onChange={(v) => set({ letterSpacing: v })} {...txn} />
        <Toggle label="UPPERCASE (Latin text)" on={s.uppercase} onChange={(v) => set({ uppercase: v })} />
      </Group>
      <Group title="Colour & outline">
        <ColorField label="Text" value={s.color} onChange={(v) => set({ color: v })} />
        <ColorField label="Highlight" value={s.highlightColor} onChange={(v) => set({ highlightColor: v })} />
        <ColorField label="Keyword colour" value={s.keywordColor ?? s.highlightColor} onChange={(v) => set({ keywordColor: v })} />
        <Slider label="Keyword size" value={s.keywordScale ?? 1} min={1} max={1.6} step={0.02} def={1} unit="×" onChange={(v) => set({ keywordScale: v })} {...txn} />
        <ColorField label="Outline" value={s.outlineColor} onChange={(v) => set({ outlineColor: v })} />
        <Slider label="Outline w." value={s.outlineWidth} min={0} max={14} step={0.5} def={3} onChange={(v) => set({ outlineWidth: v })} {...txn} />
        <Slider label="Shadow" value={s.shadow} min={0} max={12} step={0.5} def={2} onChange={(v) => set({ shadow: v })} {...txn} />
        {s.shadow > 0 && <ColorField label="Shadow colour" value={s.shadowColor ?? '#000000'} onChange={(v) => set({ shadowColor: v })} />}
        <Slider label="Glow" value={s.glow ?? 0} min={0} max={60} step={1} def={0} onChange={(v) => set({ glow: v })} {...txn} />
        {(s.glow ?? 0) > 0 && <ColorField label="Glow colour" value={s.glowColor ?? '#ffffff'} onChange={(v) => set({ glowColor: v })} />}
      </Group>
      <Group title="Background box">
        <Toggle label="Colour box behind the text" on={s.box} onChange={(v) => set({ box: v })} />
        {s.box && <>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {['#000000', '#ffffff', '#ff3d8b', '#ff8a1f', '#ffe600', '#c6ff00', '#2bd9a5', '#22d3ff', '#2563eb', '#7c3aed', '#e10600'].map((c) => <button key={c} title={c} onClick={() => set({ boxColor: c })} style={{ width: 22, height: 22, borderRadius: 99, background: c, border: s.boxColor.toLowerCase() === c ? '2px solid var(--accent-2)' : '1px solid var(--line-2)' }} />)}
          </div>
          <ColorField label="Box colour" value={s.boxColor} onChange={(v) => set({ boxColor: v })} />
          <Slider label="Box opacity" value={s.boxOpacity} min={0} max={1} step={0.01} onChange={(v) => set({ boxOpacity: v })} {...txn} />
          <Slider label="Box padding" value={s.boxPadding ?? Math.round(s.size * 0.22)} min={0} max={40} step={1} def={12} onChange={(v) => set({ boxPadding: v })} {...txn} />
          <Slider label="Corner radius" value={s.boxRadius ?? Math.round(s.size * 0.2)} min={0} max={80} step={1} def={Math.round(s.size * 0.2)} unit="px" onChange={(v) => set({ boxRadius: v })} {...txn} />
          <div className="faint" style={{ fontSize: 11 }}>The box hugs each caption line, with the same rounded corners in the preview and the exported video (it is measured from the real rendered text). For a soft shaded strip across the whole width, add a <b>Bottom shade</b> in the <b>Layers</b> tab.</div>
        </>}
      </Group>
      <Group title="Animation" open>
        <Select label="Animation" value={s.animation} options={[{ value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' }, { value: 'pop', label: 'Pop in' }, { value: 'word-highlight', label: 'Word highlight' }, { value: 'karaoke', label: 'Karaoke fill' }, { value: 'word-by-word', label: 'Word by word' }]} onChange={(v) => set({ animation: v as CaptionStyle['animation'] })} />
        {s.animation === 'word-highlight' && <Slider label="Spoken-word zoom" value={s.highlightScale ?? 1} min={1} max={1.5} step={0.01} def={1} unit="×" onChange={(v) => set({ highlightScale: v })} {...txn} />}
        <div className="faint" style={{ fontSize: 11 }}>Word-level animations follow real word timings when the engine provides them.</div>
      </Group>
    </>
  )
}
