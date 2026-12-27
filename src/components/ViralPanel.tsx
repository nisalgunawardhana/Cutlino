// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useState } from 'react'
import { AUTOCUT_LEVELS, HOOK_LINES, HOOK_TEMPLATES, STYLE_PACKS, hookTemplateById, stylePackById, type PackPlatform, type StylePack } from '@shared/hooks'
import { platformById } from '@shared/formats'
import { mainTrackId } from '@shared/magnet'
import { TITLE_STYLES, type TitleStyleId } from '@shared/viral'
import type { FrameStyle } from '@shared/frame'
import { defaultBackdrop, type Clip } from '@shared/types'
import { restoreBackground, setBackdrop } from '../lib/toolJobs'
import { placeCaptions } from '@shared/commands'
import { CAPTION_PRESETS } from '@shared/presets'
import { CutStatus } from './CutStatus'
import './viral.css'
import { projectDuration } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { autoCut, ensureSfx } from '../lib/aiJobs'
import { ColorField, Section, Select, Slider, Toggle } from './ui'
import { SfxSelect } from './SfxPicker'
import * as Ic from './icons'

/** Style packs, titles, frames, hooks and auto-cut for YouTube, TikTok and Instagram videos. */
export const ViralPanel: React.FC = () => {
  const [tab, setTab] = useState<'packs' | 'titles' | 'frames' | 'hook' | 'cut'>('packs')
  const hasVideo = useEditor((s) => s.project!.clips.some((c) => c.type === 'video'))
  return (
    <>
      <div className="panel-head"><h2>Viral toolkit</h2></div>
      <div className="tabs viral-tabs">
        {([['packs', 'Packs'], ['titles', 'Titles'], ['frames', 'Frames'], ['hook', 'Hooks'], ['cut', 'Auto cut']] as const).map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      <div className="panel-body">
        {!hasVideo && <div className="note warn">Add a video to the timeline first.</div>}
        {tab === 'packs' && <Packs />}
        {tab === 'titles' && <Titles />}
        {tab === 'frames' && <Frames />}
        {tab === 'hook' && <Hooks />}
        {tab === 'cut' && <AutoCut />}
      </div>
    </>
  )
}

const useBusy = () => {
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try { await f() } catch (e) { useEditor.getState().toast('error', (e as Error).message) }
    setBusy(false)
  }
  return { busy, run }
}

// ───────────────────────── style packs ─────────────────────────
const PLATFORM_TABS: { id: PackPlatform | 'all'; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'youtube', label: 'YouTube' }, { id: 'tiktok', label: 'TikTok' }, { id: 'instagram', label: 'Instagram' }]
const mainVideos = () => { const p = useEditor.getState().project!; const main = mainTrackId(p); return p.clips.filter((c) => c.trackId === main && c.type === 'video') }

/** A small drawing of what the pack does: frame shape, title, blur, glow and caption position. */
const PackArt: React.FC<{ pack: StylePack }> = ({ pack }) => {
  const size = platformById(pack.platform)
  const cap = CAPTION_PRESETS.find((x) => x.id === pack.caption)?.style
  const hue = [...pack.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 360
  return (
    <div className="pack-art">
      <div className={`pack-screen ${pack.glow ? 'glow' : ''}`} style={{ aspectRatio: size ? `${size.width}/${size.height}` : '9/16' }}>
        <div className={`pack-bg ${pack.blurBackground ? 'blur' : ''}`} style={{ background: `linear-gradient(160deg, hsl(${hue} 45% 42%), hsl(${(hue + 50) % 360} 40% 16%))` }} />
        {pack.title && <span className={`pack-title ${pack.title}`}>{pack.title === 'stack' ? <><small>If the</small>VIDEOS</> : pack.hookText}</span>}
        <i className="pack-head" /><i className="pack-body" />
        {!pack.title && <span className="pack-hook">{pack.hookText}</span>}
        {cap && <b className="pack-cap" style={{ background: cap.box ? cap.boxColor : 'transparent', color: cap.box ? cap.color : cap.highlightColor, fontFamily: `'${cap.font}', sans-serif` }}>Aa caption</b>}
      </div>
    </div>
  )
}

const Packs: React.FC = () => {
  const [platform, setPlatform] = useState<PackPlatform | 'all'>('all')
  const [opt, setOpt] = useState({ format: true, color: true, light: true, captions: true, hook: true, sfx: true, cut: false })
  const [hookText, setHookText] = useState('')
  const [where, setWhere] = useState({ captions: 'front', title: 'pack', background: 'pack' })
  const [lastPack, setLastPack] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const apply = (id: string) => run(async () => {
    const s = useEditor.getState(), pack = stylePackById(id)!
    if (opt.sfx) await ensureSfx()
    s.beginTxn()
    try {
      s.dispatch({
        action: 'apply_style_pack', pack: id, color: opt.color, light: opt.light, captions: opt.captions, hook: opt.hook, hookText: hookText.trim() || undefined, sfx: opt.sfx, format: opt.format,
        captionsBehind: where.captions === 'behind', titleBehind: where.title === 'pack' ? undefined : where.title === 'behind',
        blur: where.background === 'pack' ? undefined : where.background === 'blur',
      })
    } finally { s.endTxn() }
    setLastPack(id)
    if (opt.cut && pack.autoCut) await autoCut({ ...pack.autoCut, thresholdDb: -35, sfx: opt.sfx ? pack.cutSfx : null })
    const cues = useEditor.getState().project!.captions?.cues.length
    s.toast('success', `${pack.label} applied${opt.captions && !cues ? ' · caption style saved: generate captions to see it' : ''}`)
  })
  const packs = STYLE_PACKS.filter((p) => platform === 'all' || p.for.includes(platform))
  const toggle = (key: keyof typeof opt, label: string) => <Toggle label={label} on={opt[key]} onChange={(v) => setOpt({ ...opt, [key]: v })} />
  return (
    <>
      <div className="chips">{PLATFORM_TABS.map((t) => <button key={t.id} className={`chip ${platform === t.id ? 'active' : ''}`} onClick={() => setPlatform(t.id)}>{t.label}</button>)}</div>
      <details className="cap-group">
        <summary>What a pack changes</summary>
        {toggle('format', 'Video size for the platform')}
        {toggle('color', 'Colour look')}
        {toggle('light', 'Lighting')}
        {toggle('captions', 'Caption style')}
        {toggle('hook', 'Opening title')}
        {toggle('sfx', 'Sound effects')}
        {toggle('cut', 'Cut the pauses')}
      </details>
      <Select label="Captions" value={where.captions} options={[{ value: 'front', label: 'In front of me' }, { value: 'behind', label: 'Behind my head' }]} onChange={(captions) => setWhere({ ...where, captions })} />
      <Select label="Title" value={where.title} options={[{ value: 'pack', label: 'As the pack does it' }, { value: 'behind', label: 'Behind my head' }, { value: 'front', label: 'In front of me' }]} onChange={(title) => setWhere({ ...where, title })} />
      <Select label="Background" value={where.background} options={[{ value: 'pack', label: 'As the pack does it' }, { value: 'blur', label: 'Blur it' }, { value: 'keep', label: 'Do not blur' }]} onChange={(background) => setWhere({ ...where, background })} />
      <CutStatus />
      {opt.hook && <input className="input" placeholder="Your title text (optional)" aria-label="Title text" value={hookText} onChange={(e) => setHookText(e.target.value)} />}
      <div className="pack-grid">
        {packs.map((p) => {
          const size = platformById(p.platform)
          return (
            <button key={p.id} className={`pack ${lastPack === p.id ? 'active' : ''}`} disabled={busy} title={p.description} onClick={() => apply(p.id)}>
              <PackArt pack={p} />
              <b>{p.label}</b>
              <span>{p.kind} · {size?.aspect}</span>
              <em>{[p.title && 'Behind title', p.blurBackground && 'Blur', p.glow && 'Glow', p.dissolve && 'Dissolve', p.punch && 'Zoom'].filter(Boolean).join(' · ')}</em>
            </button>
          )
        })}
      </div>
      <div className="faint" style={{ fontSize: 11 }}>{busy ? 'Working…' : 'One click applies a pack. Undo (⌘/Ctrl + Z) takes it back.'}</div>
    </>
  )
}

// ───────────────────────── titles ─────────────────────────
const BehindNow: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const main = mainTrackId(project)
  const items = project.clips.filter((c) => selection.includes(c.id) && c.trackId !== main && (c.type === 'text' || c.type === 'image' || c.type === 'video'))
  // off while any clip is still sharp, so one click blurs the ones that were missed
  const videos = mainVideos()
  const blurred = videos.length > 0 && videos.every((c) => !!c.backdrop?.blur)
  const d = () => useEditor.getState().dispatch
  const each = (fn: () => void) => { const s = useEditor.getState(); s.beginTxn(); try { fn() } finally { s.endTxn() } }
  return (
    <Section title="On your video now">
      <Toggle label="Captions behind my head" on={!!project.captions?.style.behind} onChange={(on) => project.captions
        ? d()({ action: 'set_caption_style', settings: placeCaptions(project.captions.style, on) })
        : useEditor.getState().toast('info', 'Generate captions first')} />
      <Toggle label={items.length ? 'Selected item behind my head' : 'Selected text or image behind me (select one)'} on={items.length > 0 && items.every((c) => c.behind)}
        onChange={(on) => items.length && useEditor.getState().mutate((p) => ({ ...p, clips: p.clips.map((c) => (items.some((x) => x.id === c.id) ? { ...c, behind: on ? { outline: 0, color: '#ffffff' } : null, onTop: false } : c)) }))} />
      <Toggle label="Blur my background (all clips)" on={blurred} onChange={(on) => each(() => { for (const c of mainVideos()) on ? setBackdrop(c.id, { ...defaultBackdrop(), blur: 0.45 }) : restoreBackground(c.id) })} />
      <CutStatus />
    </Section>
  )
}

const Titles: React.FC = () => {
  const playhead = useEditor((s) => s.playhead)
  const [style, setStyle] = useState<TitleStyleId>('stack')
  const [text, setText] = useState('If the VIDEOS')
  const [behind, setBehind] = useState<'person' | 'object' | 'none'>('person')
  const [duration, setDuration] = useState(3)
  const add = () => {
    const s = useEditor.getState()
    s.beginTxn()
    try { s.dispatch({ action: 'add_hero_title', text: text.trim(), style, start: +playhead.toFixed(2), duration, behind }) } finally { s.endTxn() }
    if (behind === 'object') {
      const copy = useEditor.getState().project!.clips.find((c) => c.name === 'Object cover' && Math.abs(c.start - playhead) < 0.5)
      if (copy) s.select([copy.id])
      s.toast('info', 'Now fit the mask around your object: Clip panel → Mask')
    }
  }
  const pick = (id: TitleStyleId) => { setStyle(id); if (TITLE_STYLES.some((t) => t.sample.join(' ') === text)) setText(TITLE_STYLES.find((t) => t.id === id)!.sample.join(' ')) }
  return (
    <>
      <BehindNow />
      <div className="pack-grid">
        {TITLE_STYLES.map((t) => (
          <button key={t.id} className={`pack ${style === t.id ? 'active' : ''}`} onClick={() => pick(t.id)}>
            <div className={`title-art ${t.id}`}>
              {t.sample.length > 1 && <small style={{ color: t.accent }}><i>{t.sample[0]}</i><i>{t.sample[1]}</i></small>}
              <strong style={{ color: t.id === 'outline' ? t.accent : '#fff', textShadow: t.id === 'glow' ? `0 0 12px ${t.accent}` : undefined }}>{t.sample[t.sample.length - 1]}</strong>
            </div>
            <b>{t.label}</b>
          </button>
        ))}
      </div>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="1 to 4 words" aria-label="Title words" maxLength={60} />
      <Select label="Put it" value={behind} options={[{ value: 'person', label: 'Behind my head' }, { value: 'object', label: 'Behind an object' }, { value: 'none', label: 'In front' }]} onChange={(v) => setBehind(v as 'person')} />
      <Slider label="Length" value={duration} min={1} max={10} step={0.5} def={3} unit="s" onChange={setDuration} />
      <button className="btn primary" disabled={!text.trim()} onClick={add}><Ic.Sparkle size={14} />Add at playhead</button>
      <div className="faint" style={{ fontSize: 11 }}>{behind === 'person' ? 'You are cut out automatically, so the words go behind your head. It takes a moment.' : behind === 'object' ? 'Works when the camera and the object stay still: you place a mask over the object.' : 'A normal title over the video.'}</div>
    </>
  )
}

// ───────────────────────── frames and layouts ─────────────────────────
const FRAMES: { id: FrameStyle | null; label: string }[] = [
  { id: null, label: 'None' }, { id: 'card', label: 'Rounded card' }, { id: 'gradient', label: 'Colour border' }, { id: 'glow', label: 'Glow light' },
  { id: 'window', label: 'Screen window' }, { id: 'phone', label: 'Phone' }, { id: 'border', label: 'White border' },
]

const Frames: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const selection = useEditor((s) => s.selection)
  const playhead = useEditor((s) => s.playhead)
  const main = mainTrackId(project)
  const picture = (c: Clip) => c.type === 'video' || c.type === 'image'
  const under = (c: Clip) => playhead >= c.start && playhead < c.start + c.duration
  const selected = project.clips.filter((c) => selection.includes(c.id) && picture(c))
  const targets = selected.length ? selected : project.clips.filter((c) => picture(c) && c.trackId === main && under(c))
  // the presenter is the video lying over the screen recording: the selected one, else the one at the playhead
  const camera = [...selected, ...project.clips.filter(under), ...project.clips].find((c) => c.type === 'video' && c.trackId !== main && c.name !== 'Object cover')

  const setFrame = (frame: FrameStyle | null) => {
    const s = useEditor.getState()
    if (!targets.length) return s.toast('info', 'Select a video or image first')
    s.beginTxn()
    try {
      for (const c of targets) {
        s.dispatch({ action: 'set_frame', target: c.id, frame })
        // an outside border needs room, or it falls off the screen
        if (frame && frame !== 'glow' && c.transform.scale >= 1 && c.transform.x === 0 && c.transform.y === 0) s.dispatch({ action: 'set_transform', target: c.id, settings: { fit: 'contain', scale: 0.86 } })
      }
    } finally { s.endTxn() }
  }
  const layout = (fn: () => void) => { const s = useEditor.getState(); s.beginTxn(); try { fn() } finally { s.endTxn() } }
  const split = () => layout(() => {
    const s = useEditor.getState()
    s.dispatch({ action: 'set_layout', target: camera!.id, layout: project.settings.height > project.settings.width ? 'split-top' : 'split-left', fill: true })
    if (s.project!.captions) s.dispatch({ action: 'set_caption_style', settings: { positionY: 0.5 } })
  })
  return (
    <>
      <Section title="Frame">
        <div className="frame-grid">
          {FRAMES.map((f) => (
            <button key={f.label} className={`frame-pick ${targets.length && targets.every((c) => (c.frame ?? null) === f.id) ? 'active' : ''}`} onClick={() => setFrame(f.id)}>
              <i className={`frame-art ${f.id ?? 'none'}`} /><span>{f.label}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Screen glow">
        <div className="row">
          <button className="btn sm" onClick={() => layout(() => useEditor.getState().dispatch({ action: 'add_screen_glow', start: playhead, duration: 4 }))}>4 s from playhead</button>
          <button className="btn sm" onClick={() => layout(() => useEditor.getState().dispatch({ action: 'add_screen_glow', start: 0 }))}>Whole video</button>
        </div>
        <div className="faint" style={{ fontSize: 11 }}>Moving colour light round the edges, like a phone assistant. Delete it from the “Glow” track.</div>
      </Section>
      <Section title="Layouts">
        <button className="btn sm" disabled={!camera} onClick={() => layout(() => useEditor.getState().dispatch({ action: 'presenter_layout', target: camera!.id }))}>Screen video + me in a card</button>
        <button className="btn sm" disabled={!camera} onClick={split}>Split screen, captions in the middle</button>
        <div className="faint" style={{ fontSize: 11 }}>{camera ? `Uses “${camera.name}” as you, over the main video.` : 'Put the screen recording on Video 1 and your camera video on a track above it.'}</div>
      </Section>
    </>
  )
}

// ───────────────────────── hooks ─────────────────────────
const Hooks: React.FC = () => {
  const playhead = useEditor((s) => s.playhead)
  const total = useEditor((s) => projectDuration(s.project!))
  const [tpl, setTpl] = useState(HOOK_TEMPLATES[0].id)
  const [text, setText] = useState(HOOK_LINES[0].lines[0])
  const [group, setGroup] = useState(HOOK_LINES[0].id)
  const t = hookTemplateById(tpl)!
  const [dur, setDur] = useState(t.duration)
  const [punch, setPunch] = useState(t.punchIn)
  const [flash, setFlash] = useState(t.flash)
  const [sound, setSound] = useState(t.sfx)
  const [color, setColor] = useState<string | null>(null)
  const [teaser, setTeaser] = useState(false)
  const [teaserSound, setTeaserSound] = useState('whoosh')
  const [from, setFrom] = useState(Math.min(playhead, Math.max(0, total - 2)))
  const [tLen, setTLen] = useState(2.5)
  const { busy, run } = useBusy()
  const pickTemplate = (id: string) => { const x = hookTemplateById(id)!; setTpl(id); setDur(x.duration); setPunch(x.punchIn); setFlash(x.flash); setSound(x.sfx); setColor(null); if (x.sinhala && !HOOK_LINES.find((g) => g.id === 'sinhala')!.lines.includes(text)) { setGroup('sinhala'); setText(HOOK_LINES.find((g) => g.id === 'sinhala')!.lines[0]) } }
  const lines = HOOK_LINES.find((g) => g.id === group)!.lines

  const add = () => run(async () => {
    const s = useEditor.getState()
    if (sound !== 'none' || (teaser && teaserSound !== 'none')) await ensureSfx()
    s.beginTxn()
    try {
      let hookDur = dur
      if (teaser) {
        s.dispatch({ action: 'add_teaser', from, duration: tLen, flash, sfx: teaserSound })
        hookDur = Math.min(dur, tLen)
      }
      s.dispatch({ action: 'add_hook', text: text.trim() || 'Watch this', template: tpl, start: 0, duration: hookDur, punchIn: punch, flash: teaser ? false : flash, sfx: sound, color: color ?? undefined })
    } finally { s.endTxn() }
    s.seek(0)
    s.toast('success', teaser ? 'Cold-open teaser and hook added' : 'Hook added')
  })

  return (
    <>
      <Section title="Hook style">
        <div className="preset-grid">
          {HOOK_TEMPLATES.map((h) => (
            <button key={h.id} className={`preset ${tpl === h.id ? 'active' : ''}`} onClick={() => pickTemplate(h.id)}>
              <b style={{ fontFamily: `'${h.style.font}', 'Noto Sans Sinhala', sans-serif`, fontWeight: 600 }}>{h.label}</b><span>{h.description}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Hook text">
        <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="The promise that makes people keep watching" style={{ height: 'auto', padding: 8, resize: 'vertical' }} />
        <div className="chips">{HOOK_LINES.map((g) => <button key={g.id} className={`chip ${group === g.id ? 'active' : ''}`} onClick={() => setGroup(g.id)}>{g.label}</button>)}</div>
        <div className="chips">{lines.map((l) => <button key={l} className="chip" onClick={() => setText(l)}>{l}</button>)}</div>
        <div className="faint" style={{ fontSize: 11 }}>Keep it under ~8 words and make it a promise about <i>this</i> video. Lines are starting points — edit them.</div>
      </Section>
      <Section title="Colour & sound">
        <ColorField label={t.colorTarget === 'glow' ? 'Glow colour' : t.colorTarget === 'box' ? 'Box colour' : 'Title colour'} value={color ?? (t.colorTarget === 'glow' ? t.style.glowColor ?? '#ffffff' : t.colorTarget === 'box' ? t.style.boxColor ?? '#000000' : t.style.color ?? '#ffffff')} onChange={setColor} />
        <SfxSelect label="Hook sound" value={sound} onChange={setSound} />
      </Section>
      <Section title="Opening effect">
        <Slider label="Hook length" value={dur} min={1} max={6} step={0.1} def={t.duration} unit="s" onChange={setDur} />
        <Slider label="Punch-in zoom" value={punch} min={1} max={1.4} step={0.01} def={t.punchIn} unit="×" onChange={setPunch} />
        <Toggle label="White flash (pattern interrupt)" on={flash} onChange={setFlash} />
      </Section>
      <Section title="Cold-open teaser">
        <Toggle label="Copy a highlight to the start" on={teaser} onChange={setTeaser} />
        {teaser && <>
          <div className="row" style={{ gap: 6 }}>
            <Slider label="From" value={from} min={0} max={Math.max(1, total - 1)} step={0.1} def={0} unit="s" onChange={setFrom} />
          </div>
          <button className="btn sm" onClick={() => setFrom(+playhead.toFixed(2))}>Use playhead ({playhead.toFixed(1)}s)</button>
          <SfxSelect label="Teaser → video sound" value={teaserSound} onChange={setTeaserSound} />
          <Slider label="Teaser length" value={tLen} min={1} max={6} step={0.1} def={2.5} unit="s" onChange={setTLen} />
          <div className="note">The best line of the video plays first, then the video starts from the top (everything shifts later by {tLen.toFixed(1)}s; music starts after the teaser). Move the playhead to the most interesting moment and press “Use playhead”.</div>
        </>}
      </Section>
      <button className="btn primary" disabled={busy} onClick={add}><Ic.Sparkle size={14} />{busy ? 'Working…' : 'Add hook'}</button>
    </>
  )
}

// ───────────────────────── auto cut ─────────────────────────
const AutoCut: React.FC = () => {
  const selection = useEditor((s) => s.selection)
  const [level, setLevel] = useState<(typeof AUTOCUT_LEVELS)[number]['id']>('tight')
  const l0 = AUTOCUT_LEVELS.find((x) => x.id === level)!
  const [min, setMin] = useState<number>(l0.minSilence)
  const [pad, setPad] = useState<number>(l0.pad)
  const [zoom, setZoom] = useState<number>(l0.zoom)
  const [db, setDb] = useState(-35)
  const [zoomOn, setZoomOn] = useState(l0.zoom > 1)
  const [sfxOn, setSfxOn] = useState(true)
  const [sfx, setSfx] = useState('swipe')
  const [sfxVol, setSfxVol] = useState(0.7)
  const [result, setResult] = useState<{ count: number; totalSeconds: number } | null>(null)
  const { busy, run } = useBusy()
  const pick = (id: (typeof AUTOCUT_LEVELS)[number]['id']) => { const x = AUTOCUT_LEVELS.find((y) => y.id === id)!; setLevel(id); setMin(x.minSilence); setPad(x.pad); setZoom(x.zoom > 1 ? x.zoom : 1.08); setZoomOn(x.zoom > 1) }
  const go = () => run(async () => {
    const r = await autoCut({ clipIds: selection.length ? selection : undefined, minSilence: min, thresholdDb: db, pad, zoom: zoomOn ? zoom : 1, sfx: sfxOn ? sfx : null, sfxVolume: sfxVol })
    setResult(r)
    useEditor.getState().toast(r.count ? 'success' : 'info', r.count ? `Cut ${r.count} pause${r.count === 1 ? '' : 's'} · ${r.totalSeconds}s shorter` : 'No pauses found at these settings')
  })
  return (
    <>
      <Section title="Pace">
        <div className="col" style={{ gap: 6 }}>
          {AUTOCUT_LEVELS.map((x) => <button key={x.id} className={`preset ${level === x.id ? 'active' : ''}`} onClick={() => pick(x.id)}><b>{x.label}</b><span>{x.description}</span></button>)}
        </div>
      </Section>
      <Section title="Fine-tune">
        <Slider label="Shortest pause to cut" value={min} min={0.2} max={2} step={0.05} def={0.4} unit="s" onChange={setMin} />
        <Slider label="Keep around speech" value={pad} min={0} max={0.3} step={0.01} def={0.08} unit="s" onChange={setPad} />
        <Slider label="Silence threshold" value={db} min={-60} max={-20} step={1} def={-35} unit="dB" onChange={setDb} />
        <Toggle label="Jump-cut zoom (alternate punch-in)" on={zoomOn} onChange={setZoomOn} />
        {zoomOn && <Slider label="Zoom amount" value={zoom} min={1.02} max={1.3} step={0.01} def={1.08} unit="×" onChange={setZoom} />}
        <Toggle label="Sound effect on every cut" on={sfxOn} onChange={setSfxOn} />
        {sfxOn && <><SfxSelect label="Cut sound" value={sfx} onChange={setSfx} allowNone={false} /><Slider label="Sound volume" value={sfxVol} min={0.1} max={1.5} step={0.05} def={0.7} onChange={setSfxVol} /></>}
      </Section>
      <button className="btn primary" disabled={busy} onClick={go}><Ic.Scissors size={14} />{busy ? 'Listening…' : selection.length ? 'Auto-cut selected clips' : 'Auto-cut the video'}</button>
      <button className="btn" disabled={busy || !sfxOn} title="Place the selected sound on every existing cut, without cutting anything" onClick={() => run(async () => {
        await ensureSfx(); const e = useEditor.getState(), before = e.project!.clips.length
        e.dispatch({ action: 'add_cut_sfx', sound: sfx, volume: sfxVol })
        const added = useEditor.getState().project!.clips.length - before
        e.toast(added ? 'success' : 'info', added ? `Added ${added} sound${added === 1 ? '' : 's'} on cuts` : 'No cuts found (or they already have a sound)')
      })}>Add sounds to existing cuts only</button>
      {result && <div className="note">{result.count ? <>Removed <b>{result.count}</b> pause{result.count === 1 ? '' : 's'} (<b>{result.totalSeconds}s</b>). Cuts ripple across all tracks and captions; Ctrl/⌘+Z undoes the whole auto-cut.</> : 'Nothing to cut — try a shorter pause length or a higher (less negative) threshold.'}</div>}
      <div className="note">Auto-cut detects pauses from the audio level (FFmpeg silencedetect). It doesn’t understand words, so filler words (“um”, “uh”) and bad takes aren’t removed. Generate captions after cutting so timings match the final edit.</div>
    </>
  )
}
