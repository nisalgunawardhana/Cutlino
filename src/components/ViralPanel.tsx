import React, { useState } from 'react'
import { AUTOCUT_LEVELS, HOOK_LINES, HOOK_TEMPLATES, STYLE_PACKS, hookTemplateById, stylePackById } from '@shared/hooks'
import { projectDuration } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { autoCut, ensureSfx } from '../lib/aiJobs'
import { ColorField, Section, Slider, Toggle } from './ui'
import { SfxSelect } from './SfxPicker'
import * as Ic from './icons'

/** Hooks, auto-cut and one-click style packs for short-form (TikTok / Reels / Shorts) videos. */
export const ViralPanel: React.FC = () => {
  const [tab, setTab] = useState<'packs' | 'hook' | 'cut'>('packs')
  const hasVideo = useEditor((s) => s.project!.clips.some((c) => c.type === 'video'))
  return (
    <>
      <div className="panel-head"><h2>Viral toolkit</h2></div>
      <div className="tabs">
        {([['packs', 'Style packs'], ['hook', 'Hooks'], ['cut', 'Auto cut']] as const).map(([id, l]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{l}</button>)}
      </div>
      <div className="panel-body">
        {!hasVideo && <div className="note warn">Add a video to the timeline first — these tools edit the clips on it.</div>}
        {tab === 'packs' && <Packs />}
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
const Packs: React.FC = () => {
  const [opt, setOpt] = useState({ color: true, light: true, captions: true, hook: true, sfx: true, cut: false })
  const [hookText, setHookText] = useState('')
  const [lastPack, setLastPack] = useState<string | null>(null)
  const { busy, run } = useBusy()
  const apply = (id: string) => run(async () => {
    const s = useEditor.getState(), pack = stylePackById(id)!
    if (opt.sfx) await ensureSfx()
    s.beginTxn()
    try { s.dispatch({ action: 'apply_style_pack', pack: id, color: opt.color, light: opt.light, captions: opt.captions, hook: opt.hook, hookText: hookText.trim() || undefined, sfx: opt.sfx }) } finally { s.endTxn() }
    setLastPack(id)
    if (opt.cut && pack.autoCut) {
      const r = await autoCut({ ...pack.autoCut, thresholdDb: -35, sfx: opt.sfx ? pack.cutSfx : null })
      s.toast('success', `${pack.label} applied · auto-cut removed ${r.count} pause${r.count === 1 ? '' : 's'} (${r.totalSeconds}s)`)
    } else s.toast('success', `${pack.label} applied`)
  })
  const pack = lastPack ? stylePackById(lastPack) : null
  return (
    <>
      <Section title="What to apply">
        <Toggle label="Colour look" on={opt.color} onChange={(v) => setOpt({ ...opt, color: v })} />
        <Toggle label="Lighting" on={opt.light} onChange={(v) => setOpt({ ...opt, light: v })} />
        <Toggle label="Caption style" on={opt.captions} onChange={(v) => setOpt({ ...opt, captions: v })} />
        <Toggle label="Hook title + punch-in" on={opt.hook} onChange={(v) => setOpt({ ...opt, hook: v })} />
        <Toggle label="Sound effects (hook + cuts)" on={opt.sfx} onChange={(v) => setOpt({ ...opt, sfx: v })} />
        <Toggle label="Auto-cut (needs speech audio)" on={opt.cut} onChange={(v) => setOpt({ ...opt, cut: v })} />
        {opt.hook && <input className="input" placeholder="Hook text (leave empty for the pack's default)" value={hookText} onChange={(e) => setHookText(e.target.value)} />}
      </Section>
      <Section title="Packs">
        <div className="preset-grid">
          {STYLE_PACKS.map((p) => (
            <button key={p.id} className={`preset ${lastPack === p.id ? 'active' : ''}`} disabled={busy} onClick={() => apply(p.id)}>
              <b>{p.label}</b><span>{p.description}</span>
            </button>
          ))}
        </div>
        {pack && <div className="note">Applied <b>{pack.label}</b>: colour <b>{pack.color}</b>, light <b>{pack.light}</b>, captions <b>{pack.caption}</b>, hook <b>{pack.hook}</b>. Everything is editable in the Color, Light, Captions and Text panels, and one undo reverts the lot.</div>}
        <div className="note">A pack only combines settings you already have — it never changes your footage. Caption styling is saved even before captions exist, and applies when you generate them.</div>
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
