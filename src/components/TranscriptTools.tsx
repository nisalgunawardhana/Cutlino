// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { CaptionTrack, Cue } from '@shared/types'
import { EMOJI_MAX_SECONDS, cueWords } from '@shared/captions'
import { detectFillers, normWord } from '@shared/transcript'
import { EMOJI_PICKER, emojiUrl } from '@shared/emoji'
import { fmtTime, projectDuration } from '@shared/timeline'
import { useEditor } from '../store/editor'
import { playerHandle } from '../store/player'
import * as Ic from './icons'
import { ColorField, InfoTip, Slider, Toggle, ToolCard } from './ui'

const txn = { onStart: () => useEditor.getState().beginTxn(), onEnd: () => useEditor.getState().endTxn() }
const d = (cmd: Parameters<ReturnType<typeof useEditor.getState>['dispatch']>[0]) => useEditor.getState().dispatch(cmd)

/** Plays a short stretch of the timeline so a cut can be judged by ear before it is made. */
let stopTimer: number | undefined
export function playSnippet(a: number, b: number) {
  const s = useEditor.getState()
  s.seek(Math.max(0, a - 0.4))
  playerHandle.current?.play()
  window.clearTimeout(stopTimer)
  stopTimer = window.setTimeout(() => playerHandle.current?.pause(), (b - a + 0.8) * 1000)
}

const TimingNote: React.FC<{ captions: CaptionTrack }> = ({ captions }) =>
  captions.wordTiming === 'word'
    ? <div className="faint" style={{ fontSize: 11 }}>✓ These captions have measured word timings, so cuts land on the words.</div>
    : <div className="note warn">Word timings are <b>estimated</b> (spread evenly inside each phrase), so a cut can clip the edge of a neighbouring word. Press ▶ to check each one, or generate captions with <b>OpenAI Whisper</b> / <b>whisper.cpp</b> (real word timings).</div>

// ───────────────────────── cut by text ─────────────────────────
export const WordEditor: React.FC<{ captions: CaptionTrack }> = ({ captions }) => {
  const playhead = useEditor((s) => s.playhead)
  const flat = useMemo(() => captions.cues.flatMap((q) => cueWords(q).map((w, i) => ({ cue: q.id, i, w }))), [captions.cues])
  const fillers = useMemo(() => { const set = new Set<string>(); for (const h of detectFillers(captions.cues, { soft: false })) for (let i = h.from; i <= h.to; i++) set.add(`${h.cueId}:${i}`); return set }, [captions.cues])
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null)
  const anchor = useRef<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (sel && sel.b >= flat.length) setSel(null) }, [flat.length, sel])

  const pick = (idx: number, shift: boolean) => {
    if (shift && anchor.current !== null) setSel({ a: Math.min(anchor.current, idx), b: Math.max(anchor.current, idx) })
    else { anchor.current = idx; setSel({ a: idx, b: idx }) }
    useEditor.getState().seek(flat[idx].w.start)
  }
  const spans = () => {
    if (!sel) return []
    const out: { cue: string; from: number; to: number }[] = []
    for (let k = sel.a; k <= sel.b; k++) {
      const f = flat[k], last = out[out.length - 1]
      if (last && last.cue === f.cue && last.to === f.i - 1) last.to = f.i
      else out.push({ cue: f.cue, from: f.i, to: f.i })
    }
    return out
  }
  const cut = () => {
    const sp = spans()
    if (!sp.length) return
    const before = projectDuration(useEditor.getState().project!)
    if (d({ action: 'delete_words', words: sp })) {
      const gone = before - projectDuration(useEditor.getState().project!)
      useEditor.getState().toast('success', `Cut ${gone.toFixed(1)}s from the video — Undo brings it back`)
      setSel(null); anchor.current = null
    }
  }
  const toggleKey = () => {
    if (!sel) return
    const on = !flat.slice(sel.a, sel.b + 1).every((f) => f.w.key)
    useEditor.getState().beginTxn()
    for (let k = sel.a; k <= sel.b; k++) d({ action: 'mark_word', cue: flat[k].cue, index: flat[k].i, key: on })
    useEditor.getState().endTxn()
  }
  const selText = sel ? flat.slice(sel.a, sel.b + 1).map((f) => f.w.text).join(' ') : ''
  const selDur = sel ? flat[sel.b].w.end - flat[sel.a].w.start : 0

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="note">Click a word, <b>⇧-click</b> to extend, then press <span className="kbd">Delete</span> — that part of the <b>video and audio</b> is cut out and the gap closes. Undo restores it.</div>
      <TimingNote captions={captions} />
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-1)', padding: '4px 0' }}>
        <button className="btn sm danger" disabled={!sel} onClick={cut}>Cut {sel ? `“${selText.length > 22 ? selText.slice(0, 22) + '…' : selText}” · ${selDur.toFixed(1)}s` : 'selected words'}</button>
        <button className="btn sm" disabled={!sel} onClick={toggleKey}>★ Keyword</button>
        <button className="btn sm" disabled={!sel} onClick={() => sel && playSnippet(flat[sel.a].w.start, flat[sel.b].w.end)}>▶ Listen</button>
        <button className="btn sm ghost" disabled={!sel} onClick={() => { setSel(null); anchor.current = null }}>Clear</button>
      </div>
      <div ref={box} tabIndex={0} style={{ outline: 'none', lineHeight: 2.05 }}
        onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); cut() } else if (e.key === 'Escape') setSel(null); else if (e.key.toLowerCase() === 'k') toggleKey() }}>
        {captions.cues.map((q) => {
          const first = flat.findIndex((f) => f.cue === q.id)
          return (
            <div key={q.id} style={{ marginBottom: 8 }}>
              <button className="faint mono" style={{ fontSize: 10, marginRight: 6, background: 'none', border: 0, cursor: 'pointer', color: 'var(--text-3)' }} onClick={() => useEditor.getState().seek(q.start)}>{fmtTime(q.start)}</button>
              {q.emoji && <img src={emojiUrl(q.emoji)} alt={q.emoji} style={{ width: 16, height: 16, verticalAlign: 'text-bottom', marginRight: 4 }} />}
              {cueWords(q).map((w, i) => {
                const idx = first + i
                const selected = !!sel && idx >= sel.a && idx <= sel.b
                const live = playhead >= w.start && playhead < w.end
                const filler = fillers.has(`${q.id}:${i}`)
                return (
                  <span key={i} onClick={(e) => { box.current?.focus(); pick(idx, e.shiftKey) }}
                    style={{ cursor: 'pointer', padding: '2px 3px', margin: '0 1px', borderRadius: 4, background: selected ? 'var(--accent)' : live ? 'rgba(255,61,139,.25)' : undefined, color: selected ? 'var(--on-accent)' : w.key ? 'var(--warn)' : undefined, fontWeight: w.key ? 700 : undefined,
                      textDecoration: filler ? 'underline dashed var(--err)' : undefined, textUnderlineOffset: 3, fontFamily: "'Inter','Noto Sans Sinhala',sans-serif" }}
                    title={`${fmtTime(w.start)}${filler ? ' · filler sound' : ''}`}>{w.text}</span>
                )
              })}
            </div>
          )
        })}
      </div>
      <div className="faint" style={{ fontSize: 11 }}>Dashed red = filler sounds (um, uh…). Gold = keywords. <span className="kbd">K</span> toggles a keyword.</div>
    </div>
  )
}

// ───────────────────────── polish: fillers · keywords · emoji ─────────────────────────
export const PolishTools: React.FC<{ captions: CaptionTrack }> = ({ captions }) => (
  <>
    <FillerTool captions={captions} />
    <KeywordTool captions={captions} />
    <EmojiTool captions={captions} />
  </>
)

const FillerTool: React.FC<{ captions: CaptionTrack }> = ({ captions }) => {
  const [soft, setSoft] = useState(false)
  const [extra, setExtra] = useState('')
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const hits = useMemo(() => detectFillers(captions.cues, { soft, extra: extra.split(',').map((x) => x.trim()).filter(Boolean) }), [captions.cues, soft, extra])
  const key = (h: (typeof hits)[number]) => `${h.cueId}:${h.from}`
  const chosen = hits.filter((h) => !skip.has(key(h)))
  const cueOf = (id: string) => captions.cues.find((q) => q.id === id) as Cue
  const context = (h: (typeof hits)[number]) => {
    const w = cueWords(cueOf(h.cueId))
    return { before: w.slice(Math.max(0, h.from - 3), h.from).map((x) => x.text).join(' '), after: w.slice(h.to + 1, h.to + 4).map((x) => x.text).join(' ') }
  }
  const totalSec = chosen.reduce((s, h) => s + (h.end - h.start), 0)
  const remove = () => {
    const before = projectDuration(useEditor.getState().project!)
    if (d({ action: 'delete_words', pad: 0.08, words: chosen.map((h) => ({ cue: h.cueId, from: h.from, to: h.to })) })) {
      const gone = before - projectDuration(useEditor.getState().project!)
      useEditor.getState().toast('success', `Removed ${chosen.length} filler${chosen.length === 1 ? '' : 's'} (${gone.toFixed(1)}s) — Undo brings them back`)
      setSkip(new Set())
    }
  }
  return (
    <ToolCard icon={<Ic.Scissors size={15} />} title="Filler words" badge={hits.length > 0 && <span className="badge">{hits.length}</span>} info={<>
      <p>Finds “um”, “uh”, “hmm”, Sinhala “අහ්” and similar in the transcript and cuts them out of the video. Each one is listed so you can check it first.</p>
      {captions.provider === 'gemini' && <p>Gemini tends to tidy fillers away. Turn on “Keep filler words” when generating captions.</p>}
    </>}>
      {captions.wordTiming !== 'word' && <div className="tool-status warn">Estimated word timings<InfoTip label="Estimated word timings">Words are spread evenly inside each phrase, so a cut can clip a neighbouring word. Press ▶ to check each one, or generate captions with OpenAI Whisper or whisper.cpp for real word timings.</InfoTip></div>}
      <div className="tool-option">
        <span className="label">Soft fillers</span>
        <InfoTip label="Soft fillers">Also find “like”, “you know”, “basically” and similar.</InfoTip>
        <Toggle on={soft} onChange={setSoft} />
      </div>
      <input className="input" placeholder="Extra words, comma separated" aria-label="Extra words to cut" value={extra} onChange={(e) => setExtra(e.target.value)} />
      {hits.length === 0 ? <div className="tool-status">No filler words found</div> : (
        <>
          <div className="col" style={{ gap: 4, maxHeight: 230, overflow: 'auto' }}>
            {hits.map((h) => {
              const c = context(h), on = !skip.has(key(h))
              return (
                <div key={key(h)} className="row" style={{ gap: 6, background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: 6, padding: '4px 6px', opacity: on ? 1 : 0.5 }}>
                  <input type="checkbox" checked={on} onChange={() => setSkip((cur) => { const n = new Set(cur); if (n.has(key(h))) n.delete(key(h)); else n.add(key(h)); return n })} />
                  <span className="faint mono" style={{ fontSize: 10, width: 38 }}>{fmtTime(h.start)}</span>
                  <span className="grow" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><span className="faint">{c.before} </span><b style={{ color: 'var(--err)' }}>{h.text}</b><span className="faint"> {c.after}</span></span>
                  <button className="btn sm icon" title="Listen around this word" onClick={() => playSnippet(h.start, h.end)}>▶</button>
                </div>
              )
            })}
          </div>
          <button className="btn primary" disabled={!chosen.length} onClick={remove}>Remove {chosen.length} filler{chosen.length === 1 ? '' : 's'} · ≈{totalSec.toFixed(1)}s</button>
        </>
      )}
    </ToolCard>
  )
}

const KeywordTool: React.FC<{ captions: CaptionTrack }> = ({ captions }) => {
  const st = captions.style
  const [per, setPer] = useState(1)
  const [custom, setCustom] = useState('')
  const marked = captions.cues.reduce((n, q) => n + (q.words?.filter((w) => w.key).length ?? 0), 0)
  return (
    <ToolCard icon={<Ic.Type size={15} />} title="Keyword highlight" info={<>
      <p>Colours the most important word of each line: numbers, ALL-CAPS, power words (free, secret, win…) and long uncommon words.</p>
      <p>To adjust by hand, click any word in the Cut tab.</p>
    </>}>
      <ColorField label="Keyword colour" value={st.keywordColor ?? '#ffd400'} onChange={(v) => d({ action: 'set_caption_style', settings: { keywordColor: v } })} />
      <Slider label="Keyword size" value={st.keywordScale ?? 1} min={1} max={1.6} step={0.02} def={1} unit="×" onChange={(v) => d({ action: 'set_caption_style', settings: { keywordScale: v } })} {...txn} />
      <Slider label="Per caption" value={per} min={1} max={3} step={1} def={1} onChange={setPer} />
      <input className="input" placeholder="Always highlight, comma separated" aria-label="Words to always highlight" value={custom} onChange={(e) => setCustom(e.target.value)} />
      <div className="tool-actions">
        <button className="btn primary" onClick={() => { d({ action: 'highlight_keywords', perCue: per, color: st.keywordColor ?? '#ffd400', keywords: custom.split(',').map((x) => x.trim()).filter(Boolean) }); useEditor.getState().toast('success', 'Keywords highlighted') }}>Auto-highlight</button>
        <button className="btn" disabled={!marked} onClick={() => d({ action: 'highlight_keywords', clear: true })}>Clear ({marked})</button>
      </div>
    </ToolCard>
  )
}

const EmojiTool: React.FC<{ captions: CaptionTrack }> = ({ captions }) => {
  const st = captions.style
  const [density, setDensity] = useState(0.5)
  const n = captions.cues.filter((q) => q.emoji).length
  return (
    <ToolCard icon={<Ic.Sparkle size={15} />} title="Emoji stickers" info={<>
      <p>Adds an emoji above a caption containing words like fire, money, win or love, from a built-in list of about 400 English and Sinhala words.</p>
      <p>Each sticker shows for up to {EMOJI_MAX_SECONDS}s. Set one by hand in the Text tab.</p>
    </>}>
      <Slider label="How many" value={density} min={0.1} max={1} step={0.05} def={0.5} onChange={setDensity} />
      <div className="tool-actions">
        <button className="btn primary" onClick={() => { d({ action: 'add_emojis', density }); useEditor.getState().toast('success', 'Emoji added') }}>Add emoji</button>
        <button className="btn" disabled={!n} onClick={() => { useEditor.getState().beginTxn(); captions.cues.forEach((q) => q.emoji && d({ action: 'set_cue_emoji', cue: q.id, emoji: null })); useEditor.getState().endTxn() }}>Remove all ({n})</button>
      </div>
      <Toggle label="Show on video" on={st.showEmoji !== false} onChange={(v) => d({ action: 'set_caption_style', settings: { showEmoji: v } })} />
      <Slider label="Sticker size" value={st.emojiScale ?? 1.6} min={0.6} max={3} step={0.1} def={1.6} unit="×" onChange={(v) => d({ action: 'set_caption_style', settings: { emojiScale: v } })} {...txn} />
    </ToolCard>
  )
}

/** Per-caption emoji picker used in the transcript list. */
export const EmojiButton: React.FC<{ cue: Cue }> = ({ cue }) => {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn sm icon" title={cue.emoji ? 'Change emoji' : 'Add an emoji sticker'} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}>{cue.emoji ? <img src={emojiUrl(cue.emoji)} alt={cue.emoji} style={{ width: 16, height: 16 }} /> : '☺'}</button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: '100%', zIndex: 30, width: 218, background: 'var(--bg-1)', border: '1px solid var(--line-2)', borderRadius: 8, padding: 6, display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 3, boxShadow: '0 8px 24px rgba(0,0,0,.45)' }} onClick={(e) => e.stopPropagation()}>
          {EMOJI_PICKER.map((e) => <button key={e} className="btn ghost icon" style={{ height: 30 }} onClick={() => { d({ action: 'set_cue_emoji', cue: cue.id, emoji: e }); setOpen(false) }}><img src={emojiUrl(e)} alt={e} style={{ width: 20, height: 20 }} /></button>)}
          {cue.emoji && <button className="btn sm" style={{ gridColumn: '1 / -1' }} onClick={() => { d({ action: 'set_cue_emoji', cue: cue.id, emoji: null }); setOpen(false) }}>Remove emoji</button>}
        </div>
      )}
    </div>
  )
}
void normWord
