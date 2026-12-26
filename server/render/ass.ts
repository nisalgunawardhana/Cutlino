// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * ASS (libass) generation for burned-in captions and text overlays.
 * libass uses HarfBuzz shaping, so Sinhala conjuncts / vowel signs render correctly
 * as long as a Sinhala font (fonts/NotoSansSinhala.ttf) is available via `fontsdir`.
 */
import type { CaptionStyle, Clip, Project, TextStyle } from '../../shared/types'
import { cuesToPages, graphemeLength, hasSinhala, SINHALA_RE } from '../../shared/captions'
import { FONT_FAMILIES } from '../../shared/presets'

const SINHALA_FONT = 'Noto Sans Sinhala'
const LATIN_FALLBACK = 'Inter'
/** Fonts that carry Sinhala glyphs. */
const SINHALA_FONTS = new Set(FONT_FAMILIES.filter((f) => f.sinhala).map((f) => f.family))
/** …and of those, the ones with no Latin letters. */
const NO_LATIN = new Set(FONT_FAMILIES.filter((f) => 'noLatin' in f).map((f) => f.family))

const cs = (t: number) => Math.max(0, Math.round(t * 100))
function assTime(t: number): string {
  t = Math.max(0, t)
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60)
  const c = Math.min(99, Math.round((t - Math.floor(t)) * 100))
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

/** CSS colour (#rgb, #rrggbb, rgba()) → ASS &HAABBGGRR& with optional opacity multiplier (0‥1). */
export function assColor(css: string, opacity = 1): string {
  let r = 255, g = 255, b = 255, a = 1
  const hex = css.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)
  if (hex) {
    let h = hex[1]
    if (h.length === 3) h = h.split('').map((x) => x + x).join('')
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16)
    if (h.length === 8) a = parseInt(h.slice(6, 8), 16) / 255
  } else {
    const m = css.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/i)
    if (m) { r = +m[1]; g = +m[2]; b = +m[3]; if (m[4] !== undefined) a = +m[4] }
  }
  const alpha = Math.round((1 - a * opacity) * 255)
  const x = (n: number) => n.toString(16).padStart(2, '0').toUpperCase()
  return `&H${x(alpha)}${x(b)}${x(g)}${x(r)}&`
}
const colorNoAlpha = (css: string) => assColor(css).replace(/^&H../, '&H')

const sanitize = (s: string) => s.replace(/[{}\\]/g, '').replace(/\r?\n/g, '\\N')

/** Split text into runs so Sinhala glyphs use a Sinhala-capable font while Latin keeps the style font. */
function fontRuns(text: string, font: string, spacing = 0): string {
  const t = sanitize(text)
  if (!hasSinhala(t)) return t
  if (font === SINHALA_FONT) return spacing ? `{\\fsp0}${t}{\\fsp${spacing.toFixed(1)}}` : t
  const siFont = SINHALA_FONTS.has(font) ? font : SINHALA_FONT
  const latinFont = NO_LATIN.has(font) ? LATIN_FALLBACK : font
  const out: string[] = []
  let cur = '', curSi: boolean | null = null
  for (const ch of t) {
    const isSi = SINHALA_RE.test(ch) || ch === '‍' || ch === '‌'
    const neutral = /[\s.,!?'"“”‘’\-–—:;()\[\]0-9]/.test(ch) && ch !== '‍'
    const si: boolean = neutral && curSi !== null ? curSi : isSi
    if (curSi !== null && si !== curSi) { out.push(wrap(cur, curSi, siFont, latinFont, spacing)); cur = '' }
    curSi = si; cur += ch
  }
  if (cur) out.push(wrap(cur, !!curSi, siFont, latinFont, spacing))
  return out.join('')
}
// Letter-spacing would split Sinhala vowel signs from their base letters, so Sinhala runs always use zero spacing.
const wrap = (s: string, si: boolean, siFont: string, latinFont: string, spacing = 0) => {
  const sp = (v: number) => (spacing ? `\\fsp${v.toFixed(1)}` : '')
  if (si) return `{\\fn${siFont}${sp(0)}}${s}{\\fn${latinFont}${sp(spacing)}}`
  return SINHALA_FONTS.has(siFont) && siFont !== SINHALA_FONT ? `{\\fn${latinFont}${sp(spacing)}}${s}{\\fn${siFont}${sp(0)}}` : s
}

interface StyleDef { name: string; font: string; size: number; primary: string; secondary: string; outlineColor: string; back: string; bold: number; borderStyle: 1 | 3; outline: number; shadow: number; alignment: number; marginV: number; spacing?: number }
const styleLine = (s: StyleDef) =>
  `Style: ${s.name},${s.font},${s.size.toFixed(1)},${s.primary},${s.secondary},${s.outlineColor},${s.back},${s.bold},0,0,0,100,100,${(s.spacing ?? 0).toFixed(1)},0,${s.borderStyle},${s.outline.toFixed(1)},${s.shadow.toFixed(1)},${s.alignment},10,10,${s.marginV},1`

const weightTag = (w: number) => `\\b${w >= 600 ? Math.round(w / 100) * 100 : w >= 500 ? 500 : 400}`

export interface AssOptions { width: number; height: number; rangeStart?: number; rangeEnd?: number; burnCaptions: boolean; measure?: CaptionMeasure; /** per-font size factor for text clips */ textScale?: (font: string) => number }

/** Ink extents of caption lines as libass really draws them (see measure.ts); lets rounded boxes hug the text. */
export interface CaptionMeasure {
  /** libass line string → ink left/right relative to its centre anchor, px */
  lines: Map<string, { l: number; r: number }>
  /** ink top (negative) / bottom (positive) relative to the line's bottom anchor, for Latin-only and Sinhala-containing lines */
  v: { latin: { t: number; b: number }; si: { t: number; b: number } }
}

/** Text of one caption line exactly as it is handed to libass (font runs, upper-casing, no colour tags). */
export function captionLineText(words: { text: string }[], st: CaptionStyle, scale: number): string {
  return words.map((w) => fontRuns(st.uppercase ? w.text.toLocaleUpperCase() : w.text, st.font, (st.letterSpacing ?? 0) * scale)).join(' ')
}

export function buildAss(p: Project, o: AssOptions): string | null {
  const { width: W, height: H } = o
  const scale = Math.min(W, H) / 1080
  const t0 = o.rangeStart ?? 0
  const t1 = o.rangeEnd ?? Infinity
  const events: { layer: number; start: number; end: number; style: string; text: string }[] = []
  const styles: StyleDef[] = []

  // ───── captions ─────
  const cap = p.captions
  if (o.burnCaptions && cap && cap.visible && cap.cues.length) {
    const st = cap.style
    const capStyle = captionStyleDef(st, scale, o.textScale)
    styles.push(capStyle)
    const pages = cuesToPages(cap.cues, st)
    const cx = W / 2 + (st.positionX ?? 0) * W
    const posY = Math.round(st.positionY * H)
    const pos = `\\an2\\pos(${cx.toFixed(0)},${posY})`
    const hl = colorNoAlpha(st.highlightColor)
    const base = colorNoAlpha(st.color)
    const kwCol = colorNoAlpha(st.keywordColor ?? st.highlightColor)
    const kwScale = Math.round((st.keywordScale ?? 1) * 100)
    const txt = (w: string) => fontRuns(st.uppercase ? w.toLocaleUpperCase() : w, st.font, (st.letterSpacing ?? 0) * scale)
    const lineSep = '\\N'
    const wt = weightTag(st.weight)
    const lead = `{${pos}${wt}}`
    const pitch = st.size * scale * st.lineSpacing
    // Background boxes are drawn as real rounded rectangles (libass' own box has square corners), one per caption line.
    const padX = (st.boxPadding ?? st.size * 0.4) * scale, padY = (st.boxPadding ?? st.size * 0.1) * scale
    const radius = (st.boxRadius ?? st.size * 0.2) * scale
    const boxAss = (opacity: number) => `\\1c${colorNoAlpha(st.boxColor)}\\1a&H${assColor(st.boxColor, opacity).slice(2, 4)}&`

    for (const page of pages) {
      const words = page.lines.flat()
      const entry = (() => {
        switch (st.animation) {
          case 'pop': return '{\\fscx78\\fscy78\\t(0,140,\\fscx100\\fscy100)}'
          case 'fade': return '{\\fad(140,140)}'
          default: return ''
        }
      })()
      /** One libass string per caption line ('' = nothing revealed on that line yet). */
      const lineStrings = (hlIndex: number | null, upTo = Infinity, karaoke = false): string[] => {
        let idx = 0
        return page.lines.map((line) => line.map((w) => {
          const i = idx++
          if (i >= upTo) return ''
          const t = txt(w.text)
          if (karaoke) return `{\\kf${Math.max(1, cs(w.end - w.start))}}${t}`
          if (hlIndex !== null && i === hlIndex) { const k = Math.round((st.highlightScale ?? 1) * 100); return k > 100 ? `{\\c${hl}\\fscx${k}\\fscy${k}}${t}{\\c${base}\\fscx100\\fscy100}` : `{\\c${hl}}${t}{\\c${base}}` }
          if (w.key) return kwScale > 100 ? `{\\c${kwCol}\\fscx${kwScale}\\fscy${kwScale}}${t}{\\c${base}\\fscx100\\fscy100}` : `{\\c${kwCol}}${t}{\\c${base}}`
          return t
        }).filter(Boolean).join(' '))
      }
      const joinLines = (hlIndex: number | null, upTo = Infinity, karaoke = false) => lineStrings(hlIndex, upTo, karaoke).filter(Boolean).join(lineSep)
      const glowTag = (st.glow ?? 0) > 0 && !st.box ? (() => { const g = st.glow! * scale, col = colorNoAlpha(st.glowColor ?? '#ffffff'); return `\\bord${(g * 0.3).toFixed(1)}\\blur${(g * 0.95).toFixed(1)}\\shad0\\1c${col}&\\3c${col}&\\3a&H20&` })() : ''

      if (st.box) {
        // ── rounded background boxes (one drawing per line, behind the text) ──
        const L = page.lines.length
        const lineY = (k: number) => posY - (L - 1 - k) * pitch
        const boxFade = st.animation === 'fade' ? '\\fad(140,140)' : ''
        page.lines.forEach((line, k) => {
          const key = captionLineText(line, st, scale)
          const kind = hasSinhala(key) ? 'si' : 'latin'
          const m = o.measure?.lines.get(key) ?? estimateLine(line, st, scale)
          const v = o.measure?.v[kind] ?? { t: -st.size * scale * (kind === 'si' ? 1.0 : 0.95), b: st.size * scale * (kind === 'si' ? 0.38 : 0.26) }
          const y = lineY(k)
          const x0 = cx + m.l - padX, x1 = cx + m.r + padX, y0 = y + v.t - padY, y1 = y + v.b + padY
          events.push({ layer: 0, start: page.start, end: page.end, style: capStyle.name, text: `{\\an7\\pos(0,0)\\bord0\\shad0\\blur0${boxAss(st.boxOpacity)}${boxFade}\\p1}${roundedRect(x0, y0, x1, y1, radius)}{\\p0}` })
        })
        const pushLines = (start: number, end: number, strs: string[], prefix = '') => {
          strs.forEach((t, k) => { if (t) events.push({ layer: 1, start, end, style: capStyle.name, text: `{\\an2\\pos(${cx.toFixed(0)},${lineY(k).toFixed(0)})${wt}}` + prefix + t }) })
        }
        switch (st.animation) {
          case 'word-highlight':
            words.forEach((w, i) => { const s0 = i === 0 ? page.start : w.start, e = i < words.length - 1 ? words[i + 1].start : page.end; pushLines(s0, Math.max(e, s0 + 0.04), lineStrings(i), i === 0 ? '{\\fscx85\\fscy85\\t(0,120,\\fscx100\\fscy100)}' : '') })
            break
          case 'karaoke': pushLines(page.start, page.end, lineStrings(null, Infinity, true), '{\\fad(80,80)}'); break
          case 'word-by-word':
            words.forEach((w, i) => { const s0 = i === 0 ? page.start : w.start, e = i < words.length - 1 ? words[i + 1].start : page.end; pushLines(s0, Math.max(e, s0 + 0.04), lineStrings(null, i + 1), '{\\fscx85\\fscy85\\t(0,100,\\fscx100\\fscy100)}') })
            break
          default: pushLines(page.start, page.end, lineStrings(null), entry)
        }
        continue
      }

      const push = (start: number, end: number, text: string) => {
        // soft glow: a blurred coloured copy drawn first (same timing), then the real text on top
        if (glowTag) events.push({ layer: 1, start, end, style: capStyle.name, text: `{${pos}${wt}${glowTag}}` + text })
        events.push({ layer: 1, start, end, style: capStyle.name, text: lead + text })
      }

      switch (st.animation) {
        case 'word-highlight':
          words.forEach((w, i) => {
            const s0 = i === 0 ? page.start : w.start
            const e = i < words.length - 1 ? words[i + 1].start : page.end
            push(s0, Math.max(e, s0 + 0.04), (i === 0 ? '{\\fscx85\\fscy85\\t(0,120,\\fscx100\\fscy100)}' : '') + joinLines(i))
          })
          break
        case 'karaoke':
          push(page.start, page.end, `{\\fad(80,80)}` + joinLines(null, Infinity, true))
          break
        case 'word-by-word':
          words.forEach((w, i) => {
            const s0 = i === 0 ? page.start : w.start
            const e = i < words.length - 1 ? words[i + 1].start : page.end
            push(s0, Math.max(e, s0 + 0.04), `{\\fscx85\\fscy85\\t(0,100,\\fscx100\\fscy100)}` + joinLines(null, i + 1))
          })
          break
        default:
          push(page.start, page.end, entry + joinLines(null))
      }
    }
  }

  // ───── text clips ─────
  const texts = p.clips.filter((c) => c.type === 'text' && c.text && !p.tracks.find((t) => t.id === c.trackId)?.hidden)
  texts.forEach((c, i) => {
    if (c.start + c.duration <= t0 || c.start >= t1) return
    const ts = c.text!.style
    const name = `T${i}`
    const def = textStyleDef(ts, name, scale, c)
    styles.push({ ...def, size: def.size * (o.textScale?.(ts.font) ?? 1) })
    const x = W / 2 + c.transform.x * W
    const y = H / 2 + c.transform.y * H
    const an = ts.align === 'left' ? 4 : ts.align === 'right' ? 6 : 5
    const px = ts.align === 'left' ? x - W * 0.4 : ts.align === 'right' ? x + W * 0.4 : x
    const content = ts.uppercase ? c.text!.content.toLocaleUpperCase() : c.text!.content
    const rot = c.transform.rotation ? `\\frz${(-c.transform.rotation).toFixed(1)}` : ''
    const sc = c.transform.scale !== 1 ? `\\fscx${(c.transform.scale * 100).toFixed(0)}\\fscy${(c.transform.scale * 100).toFixed(0)}` : ''
    const alpha = c.transform.opacity < 1 ? `\\alpha&H${Math.round((1 - c.transform.opacity) * 255).toString(16).padStart(2, '0').toUpperCase()}&` : ''
    const head = `\\an${an}${rot}${alpha}${weightTag(ts.weight)}`
    const start = c.start, end = c.start + c.duration
    const body = (s: string) => fontRuns(s, ts.font)
    const firstEvent = events.length
    switch (c.text!.animation) {
      case 'fade': events.push({ layer: 0, start, end, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})\\fad(250,250)${sc}}${body(content)}` }); break
      case 'pop': events.push({ layer: 0, start, end, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})\\fscx${(c.transform.scale * 60).toFixed(0)}\\fscy${(c.transform.scale * 60).toFixed(0)}\\t(0,200,\\fscx${(c.transform.scale * 100).toFixed(0)}\\fscy${(c.transform.scale * 100).toFixed(0)})}${body(content)}` }); break
      case 'slide-up': events.push({ layer: 0, start, end, style: name, text: `{${head}\\move(${px.toFixed(0)},${(y + 60 * scale).toFixed(0)},${px.toFixed(0)},${y.toFixed(0)},0,350)\\fad(200,150)${sc}}${body(content)}` }); break
      case 'slide-down': case 'slide-left': case 'slide-right': {
        const anim = c.text!.animation
        const fromX = anim === 'slide-left' ? px + 90 * scale : anim === 'slide-right' ? px - 90 * scale : px
        const fromY = anim === 'slide-down' ? y - 60 * scale : y
        events.push({ layer: 0, start, end, style: name, text: `{${head}\\move(${fromX.toFixed(0)},${fromY.toFixed(0)},${px.toFixed(0)},${y.toFixed(0)},0,350)\\fad(200,150)${sc}}${body(content)}` }); break
      }
      case 'zoom-out': events.push({ layer: 0, start, end, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})\\fad(150,0)\\fscx${(c.transform.scale * 150).toFixed(0)}\\fscy${(c.transform.scale * 150).toFixed(0)}\\t(0,300,\\fscx${(c.transform.scale * 100).toFixed(0)}\\fscy${(c.transform.scale * 100).toFixed(0)})}${body(content)}` }); break
      case 'blur-in': events.push({ layer: 0, start, end, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})\\fad(250,0)${sc}\\blur12\\t(0,350,\\blur0)}${body(content)}` }); break
      case 'typewriter': {
        const chars = [...content]
        const steps = Math.min(chars.length, 60)
        const reveal = Math.min(c.duration * 0.6, chars.length * 0.05)
        for (let k = 1; k <= steps; k++) {
          const n = Math.ceil((k / steps) * chars.length)
          const s = start + ((k - 1) / steps) * reveal
          const e = k === steps ? end : start + (k / steps) * reveal
          events.push({ layer: 0, start: s, end: e, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})${sc}}${body(chars.slice(0, n).join(''))}` })
        }
        break
      }
      default: events.push({ layer: 0, start, end, style: name, text: `{${head}\\pos(${px.toFixed(0)},${y.toFixed(0)})${sc}}${body(content)}` })
    }
    // soft outer glow: a blurred, coloured copy drawn *under* the text (same timing / animation)
    if ((ts.glow ?? 0) > 0 && !ts.box) {
      const g = ts.glow! * scale, col = colorNoAlpha(ts.glowColor ?? '#ffffff')
      const tag = `\\bord${(g * 0.3).toFixed(1)}\\blur${(g * 0.95).toFixed(1)}\\shad0\\1c${col}&\\3c${col}&\\3a&H20&`
      const glows = events.slice(firstEvent).map((e) => ({ ...e, text: e.text.replace('\\blur12\\t(0,350,\\blur0)', '').replace(/^\{/, `{${tag}`) }))
      events.splice(firstEvent, 0, ...glows)
    }
  })

  const live = events
    .filter((e) => e.end > t0 && e.start < t1)
    .map((e) => ({ ...e, start: Math.max(0, e.start - t0), end: Math.max(0.02, Math.min(e.end, t1) - t0) }))
  if (!live.length) return null

  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]',
    'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    ...styles.map(styleLine), '',
    '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
    ...live.map((e) => `Dialogue: ${e.layer},${assTime(e.start)},${assTime(e.end)},${e.style},,0,0,0,,${e.text}`), '',
  ].join('\n')
}


/** Closed rounded-rectangle path in ASS drawing syntax (cubic Béziers for the corners). */
export function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): string {
  const rr = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2))
  const f = (n: number) => n.toFixed(1)
  if (rr < 0.5) return `m ${f(x0)} ${f(y0)} l ${f(x1)} ${f(y0)} ${f(x1)} ${f(y1)} ${f(x0)} ${f(y1)}`
  const k = rr * 0.4477 // 1 − 0.5523: distance from the corner to the Bézier control point
  return [
    `m ${f(x0 + rr)} ${f(y0)}`, `l ${f(x1 - rr)} ${f(y0)}`,
    `b ${f(x1 - k)} ${f(y0)} ${f(x1)} ${f(y0 + k)} ${f(x1)} ${f(y0 + rr)}`, `l ${f(x1)} ${f(y1 - rr)}`,
    `b ${f(x1)} ${f(y1 - k)} ${f(x1 - k)} ${f(y1)} ${f(x1 - rr)} ${f(y1)}`, `l ${f(x0 + rr)} ${f(y1)}`,
    `b ${f(x0 + k)} ${f(y1)} ${f(x0)} ${f(y1 - k)} ${f(x0)} ${f(y1 - rr)}`, `l ${f(x0)} ${f(y0 + rr)}`,
    `b ${f(x0)} ${f(y0 + k)} ${f(x0 + k)} ${f(y0)} ${f(x0 + rr)} ${f(y0)}`,
  ].join(' ')
}

/** Rough line width when libass could not be asked (unit tests, dry runs): ≈ 0.56 em per character. */
function estimateLine(line: { text: string }[], st: CaptionStyle, scale: number) {
  const chars = graphemeLength(line.map((w) => w.text).join(' '))
  const w = chars * (st.size * scale * 0.56 + (st.letterSpacing ?? 0) * scale)
  return { l: -w / 2, r: w / 2 }
}

/** Probe script: every distinct caption line (and a tall reference glyph string per script) shown for 1 s each, so ffmpeg can measure real libass ink extents. */
export function captionProbe(p: Project, o: AssOptions): { ass: string; texts: string[]; canvas: { w: number; h: number } } | null {
  const cap = p.captions
  if (!o.burnCaptions || !cap || !cap.visible || !cap.cues.length || !cap.style.box) return null
  const st = cap.style
  const scale = Math.min(o.width, o.height) / 1080
  const keys = new Set<string>()
  for (const page of cuesToPages(cap.cues, st)) for (const line of page.lines) keys.add(captionLineText(line, st, scale))
  const refs = ['ÅgÇ|', 'ශ්‍රීඉgÅ']
  const texts = [...refs.map((r) => fontRuns(st.uppercase ? r.toLocaleUpperCase() : r, st.font, (st.letterSpacing ?? 0) * scale)), ...keys]
  const def = { ...captionStyleDef(st, scale, o.textScale), borderStyle: 1 as const, outline: 0, shadow: 0, primary: '&H00FFFFFF', secondary: '&H00FFFFFF', alignment: 2 }
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2)
  const canvas = { w: even(o.width * 2), h: even(Math.max(64, st.size * scale * (o.textScale?.(st.font) ?? 1) * 3.2)) }
  const anchor = `\\an2\\pos(${canvas.w / 2},${Math.round(canvas.h * 0.72)})${weightTag(st.weight)}\\bord0\\shad0\\blur0`
  const ass = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${canvas.w}`, `PlayResY: ${canvas.h}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]', 'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    styleLine(def), '', '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
    ...texts.map((t, i) => `Dialogue: 0,${assTime(i)},${assTime(i + 0.99)},${def.name},,0,0,0,,{${anchor}}${t}`), '',
  ].join('\n')
  return { ass, texts, canvas }
}

function captionStyleDef(st: CaptionStyle, scale: number, textScale?: AssOptions['textScale']): StyleDef {
  const karaoke = st.animation === 'karaoke'
  return {
    name: 'Caption', font: st.font, size: st.size * scale * (textScale?.(st.font) ?? 1),
    primary: karaoke ? assColor(st.highlightColor) : assColor(st.color),
    secondary: assColor(st.color),
    outlineColor: assColor(st.outlineColor),
    back: assColor(st.shadowColor ?? '#000000', 0.55),
    bold: st.weight >= 600 ? -1 : 0, borderStyle: 1, spacing: (st.letterSpacing ?? 0) * scale,
    outline: st.outlineWidth * scale, shadow: st.box ? 0 : st.shadow * scale, alignment: 2, marginV: 20,
  }
}
function textStyleDef(ts: TextStyle, name: string, scale: number, c: Clip): StyleDef {
  return {
    name, font: ts.font, size: ts.size * scale, primary: assColor(ts.color, 1), secondary: assColor(ts.color),
    outlineColor: ts.box ? assColor(ts.boxColor, ts.boxOpacity) : assColor(ts.outlineColor),
    back: ts.box ? assColor(ts.boxColor, ts.boxOpacity) : assColor(ts.shadowColor, 0.7),
    bold: ts.weight >= 600 ? -1 : 0, borderStyle: ts.box ? 3 : 1,
    outline: ts.box ? Math.max(6, ts.size * scale * 0.22) : ts.outlineWidth * scale, shadow: ts.shadow * scale, alignment: 5, marginV: 10 + Math.round(c.transform.y * 0),
  }
}
