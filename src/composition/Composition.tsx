import React, { useMemo } from 'react'
import { AbsoluteFill, Html5Audio, Html5Video, Img, Sequence, useCurrentFrame, useVideoConfig } from 'remotion'
import type { CaptionTrack, Clip, MediaAsset, Project, TextStyle } from '@shared/types'
import { gradeToPreview, gradeKey, previewActive } from '@shared/grade'
import { useEditor } from '../store/editor'
import { cuesToPages, emojiPlacements, type CaptionPage } from '@shared/captions'
import { emojiUrl } from '@shared/emoji'
import { reframeAt } from '@shared/timeline'
import { behindLayers, captionsBehind, isBehind } from '@shared/behind'
import { paintFrame, type FrameStyle } from '@shared/frame'

export interface CompProps { project: Project; media: Record<string, MediaAsset | undefined>; [k: string]: unknown }

const px = (n: number) => `${n}px`
export const mediaSrc = (m: MediaAsset, preferProxy = true) => (preferProxy && m.proxyUrl ? m.proxyUrl : m.url)

/** Display box (canvas px) for a clip's *cropped* source, mirrors server/render/build.ts. */
export function fitBox(srcW: number, srcH: number, W: number, H: number, c: Clip) {
  const cr = c.transform.crop
  const sw = srcW * (1 - cr.l - cr.r), sh = srcH * (1 - cr.t - cr.b)
  let kx: number, ky: number
  if (c.transform.fit === 'fill') { kx = W / sw; ky = H / sh }
  else { const k = c.transform.fit === 'cover' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh); kx = ky = k }
  const bw = sw * kx * c.transform.scale * (c.blur > 0 ? 1.06 : 1), bh = sh * ky * c.transform.scale * (c.blur > 0 ? 1.06 : 1)
  return { bw, bh, sw, sh }
}

// ───────────────────────── grade SVG filters ─────────────────────────
const GradeDefs: React.FC<{ clips: Clip[] }> = ({ clips }) => {
  const detail = useEditor((s) => s.fxPreview)
  const { width: W, height: H } = useVideoConfig()
  const sc = Math.min(W, H) / 1080
  const items = useMemo(() => clips.filter((c) => previewActive(c.grade, detail)).map((c) => ({ id: `g-${c.id}`, key: gradeKey(c.grade), spec: gradeToPreview(c.grade) })), [clips, detail])
  if (!items.length) return null
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        {items.map(({ id, spec }) => {
          // same order as the export (server/render: hqdn3d → colour → curves → clarity → sharpen → glow); detail effects are previews of the FFmpeg result
          const steps: React.ReactNode[] = []
          let prev = 'SourceGraphic'
          const add = (name: string, node: (inName: string) => React.ReactNode) => { steps.push(node(prev)); prev = name }
          if (detail && spec.denoise > 0.01) add('dn', (i) => <feGaussianBlur key="dn" in={i} stdDeviation={(0.35 + 0.9 * spec.denoise) * sc} result="dn" />)
          if (spec.matrix) add('cm', (i) => <feColorMatrix key="cm" in={i} type="matrix" values={spec.matrix!} result="cm" />)
          if (spec.curves) add('ct', (i) => (
            <feComponentTransfer key="ct" in={i} result="ct"><feFuncR type="table" tableValues={spec.tableR} /><feFuncG type="table" tableValues={spec.tableG} /><feFuncB type="table" tableValues={spec.tableB} /></feComponentTransfer>
          ))
          // unsharp mask: out = src + amount × (src − blur(src))
          const unsharp = (name: string, sigma: number, amount: number) => add(name, (i) => (
            <React.Fragment key={name}><feGaussianBlur in={i} stdDeviation={sigma * sc} result={`${name}b`} /><feComposite in={i} in2={`${name}b`} operator="arithmetic" k1="0" k2={1 + amount} k3={-amount} k4="0" result={name} /></React.Fragment>
          ))
          if (detail && spec.clarity > 0) unsharp('cl', 3, spec.clarity * 0.9)
          if (detail && spec.sharpen > 0) unsharp('sh', 1, spec.sharpen * 1.6)
          if (detail && spec.glow > 0) add('gl', (i) => (
            <React.Fragment key="gl"><feGaussianBlur in={i} stdDeviation={14 * sc} result="glb" /><feColorMatrix in="glb" type="matrix" values={`${spec.glow * 0.8} 0 0 0 0  0 ${spec.glow * 0.8} 0 0 0  0 0 ${spec.glow * 0.8} 0 0  0 0 0 1 0`} result="glk" /><feBlend in={i} in2="glk" mode="screen" result="gl" /></React.Fragment>
          ))
          return <filter key={id} id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">{steps}</filter>
        })}
      </defs>
    </svg>
  )
}

// ───────────────────────── visual clip ─────────────────────────
const ease = (x: number) => x * x * (3 - 2 * x)

const VisualClip: React.FC<{ clip: Clip; media?: MediaAsset; cutoutMedia?: MediaAsset; W: number; H: number; fps: number; muted: boolean; tight?: boolean }> = ({ clip: c, media, cutoutMedia, W, H, fps, muted, tight }) => {
  const frame = useCurrentFrame()
  const detail = useEditor((s) => s.fxPreview)
  const t = frame / fps
  const tr = c.transform
  const span = c.duration * c.speed

  // transitions
  let opacity = tr.opacity, dx = 0, dy = 0, zoom = 1
  const tin = c.transitionIn, tout = c.transitionOut
  if (tin) {
    const p = ease(Math.min(1, t / tin.duration))
    if (tin.type === 'fade') opacity *= p
    else if (tin.type === 'zoom') { opacity *= p; zoom *= 1.15 - 0.15 * p }
    else if (p < 1) { const d = 1 - p; if (tin.type === 'slide-left') dx += W * d; if (tin.type === 'slide-right') dx -= W * d; if (tin.type === 'slide-up') dy += H * d; if (tin.type === 'slide-down') dy -= H * d }
  }
  if (tout) {
    const p = ease(Math.min(1, Math.max(0, (t - (c.duration - tout.duration)) / tout.duration)))
    if (tout.type === 'fade' || tout.type === 'zoom') opacity *= 1 - p
    else { if (tout.type === 'slide-left') dx -= W * p; if (tout.type === 'slide-right') dx += W * p; if (tout.type === 'slide-up') dy -= H * p; if (tout.type === 'slide-down') dy += H * p }
  }

  const filters: string[] = []
  if (previewActive(c.grade, detail)) filters.push(`url(#g-${c.id})`)
  if (c.blur > 0) filters.push(`blur(${c.blur * 40 * (Math.min(W, H) / 1080)}px)`)
  const filter = filters.length ? filters.join(' ') : undefined
  const vig = c.grade.vignette

  const wrapperBase: React.CSSProperties = { position: 'absolute', left: '50%', top: '50%', overflow: 'hidden', opacity, filter }
  const common = `translate(${tr.x * W + dx}px, ${tr.y * H + dy}px) rotate(${tr.rotation}deg) scale(${(tr.flipH ? -1 : 1) * zoom}, ${(tr.flipV ? -1 : 1) * zoom})`

  if (c.type === 'background') {
    const bg = c.background
    const style: React.CSSProperties = bg?.kind === 'gradient'
      ? { background: gradientCss(bg, W, H) }
      : { background: bg?.kind === 'solid' ? bg.color : '#000' }
    const mixBlendMode = c.blend && c.blend !== 'normal' ? (c.blend === 'softlight' ? 'soft-light' : c.blend === 'hardlight' ? 'hard-light' : c.blend === 'addition' ? 'plus-lighter' : c.blend) : undefined
    return <AbsoluteFill style={{ ...style, opacity, filter, mixBlendMode: mixBlendMode as React.CSSProperties['mixBlendMode'] }} />
  }
  if (!media) return null

  const useCutout = !!(c.cutout && cutoutMedia && c.in >= c.cutout.from - 0.05 && c.in + span <= c.cutout.to + 0.05)
  const srcMedia = useCutout ? cutoutMedia! : media
  const trimBefore = Math.max(0, Math.round((useCutout ? c.in - c.cutout!.from : c.in) * fps))
  const srcW = media.width || W, srcH = media.height || H

  const player = media.kind === 'image'
    ? null
    : (style: React.CSSProperties) => (
      <Html5Video
        src={mediaSrc(srcMedia, !useCutout)} trimBefore={trimBefore} playbackRate={c.speed} muted={muted || c.audio.muted}
        volume={(f: number) => Math.min(1, c.audio.volume * audioFade(c, f / fps))} style={style} pauseWhenBuffering acceptableTimeShiftInSeconds={tight ? 0.08 : 0.4}
      />
    )
  const image = (style: React.CSSProperties) => <Img src={media.url} style={style} />
  const el = (style: React.CSSProperties) => (media.kind === 'image' ? image(style) : player!(style))

  // ─ reframe: cover-fit + moving crop window
  if (c.reframe && media.kind === 'video') {
    // the user crop applies first, then the reframe window moves inside what is left (same order as the export)
    const { l, t: top0, r, b } = tr.crop
    const keepW = Math.max(0.05, 1 - l - r), keepH = Math.max(0.05, 1 - top0 - b)
    const k = Math.max(W / (srcW * keepW), H / (srcH * keepH)) * c.reframe.zoom
    const cw = srcW * keepW * k, ch = srcH * keepH * k
    const { cx, cy } = reframeAt(c.reframe.keyframes, t * c.speed)
    const left = Math.min(Math.max(cx * cw - W / 2, 0), cw - W), top = Math.min(Math.max(cy * ch - H / 2, 0), ch - H)
    return (
      <AbsoluteFill style={{ overflow: 'hidden', opacity, filter }}>
        {el({ position: 'absolute', width: px(cw / keepW), height: px(ch / keepH), left: px(-left - (l * cw) / keepW), top: px(-top - (top0 * ch) / keepH), objectFit: 'fill' })}
        {vig > 0 && <Vignette v={vig} />}
      </AbsoluteFill>
    )
  }

  const { bw, bh } = fitBox(srcW, srcH, W, H, c)
  const cr = tr.crop
  if (c.frame) {
    const flip = `scale(${tr.flipH ? -1 : 1}, ${tr.flipV ? -1 : 1})`
    return (
      <Framed style={c.frame} w={Math.round(bw)} h={Math.round(bh)} wrapper={{ position: 'absolute', opacity, filter }} move={`translate(${tr.x * W + dx}px, ${tr.y * H + dy}px) rotate(${tr.rotation}deg) scale(${zoom})`}>
        <div style={{ width: '100%', height: '100%', overflow: 'hidden', transform: flip, position: 'relative' }}>
          {el({ position: 'absolute', width: px(bw / Math.max(0.05, 1 - cr.l - cr.r)), height: px(bh / Math.max(0.05, 1 - cr.t - cr.b)), left: px((-cr.l * bw) / Math.max(0.05, 1 - cr.l - cr.r)), top: px((-cr.t * bh) / Math.max(0.05, 1 - cr.t - cr.b)), objectFit: 'fill' })}
          {vig > 0 && <Vignette v={vig} />}
        </div>
      </Framed>
    )
  }
  const fullW = bw / Math.max(0.05, 1 - cr.l - cr.r), fullH = bh / Math.max(0.05, 1 - cr.t - cr.b)
  return (
    <div style={{ ...wrapperBase, width: px(bw), height: px(bh), transform: `translate(-50%, -50%) ${common}` }}>
      {el({ position: 'absolute', width: px(fullW), height: px(fullH), left: px(-cr.l * fullW), top: px(-cr.t * fullH), objectFit: 'fill' })}
      {vig > 0 && <Vignette v={vig} />}
    </div>
  )
}

const frameUrls = new Map<string, { url: string; geo: ReturnType<typeof paintFrame>['geo'] }>()
function frameImage(style: FrameStyle, w: number, h: number) {
  const key = `${style}:${w}x${h}`
  let hit = frameUrls.get(key)
  if (!hit) {
    const { geo, rgba } = paintFrame(style, w, h)
    const canvas = document.createElement('canvas')
    canvas.width = geo.width; canvas.height = geo.height
    canvas.getContext('2d')!.putImageData(new ImageData(rgba, geo.width, geo.height), 0, 0)
    if (frameUrls.size > 40) frameUrls.clear() // resizing paints many sizes
    frameUrls.set(key, (hit = { url: canvas.toDataURL(), geo }))
  }
  return hit
}

/** The picture stays centred where the clip is; the frame is drawn around it. */
const Framed: React.FC<{ style: FrameStyle; w: number; h: number; wrapper: React.CSSProperties; move: string; children: React.ReactNode }> = ({ style, w, h, wrapper, move, children }) => {
  const { url, geo } = frameImage(style, Math.max(2, w), Math.max(2, h))
  const cx = geo.left + w / 2, cy = geo.top + h / 2
  return (
    <div style={{ ...wrapper, left: `calc(50% - ${cx}px)`, top: `calc(50% - ${cy}px)`, width: geo.width, height: geo.height, transformOrigin: `${cx}px ${cy}px`, transform: move }}>
      <img src={url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', left: geo.left, top: geo.top, width: w, height: h }}>{children}</div>
    </div>
  )
}

export function gradientCss(bg: Extract<NonNullable<Clip['background']>, { kind: 'gradient' }>, W: number, H: number): string {
  const c0 = hexA(bg.from, bg.fromAlpha ?? 1), c1 = hexA(bg.to, bg.toAlpha ?? 1)
  if (bg.shape === 'radial') {
    const r = Math.max(8, (bg.radius ?? 0.8) * Math.max(W, H) * (bg.stop ?? 1))
    return `radial-gradient(circle ${r}px at ${(bg.cx ?? 0.5) * 100}% ${(bg.cy ?? 0.5) * 100}%, ${c0} 0%, ${c1} 100%)`
  }
  return `linear-gradient(${bg.angle}deg, ${c0} 0%, ${c1} ${Math.round((bg.stop ?? 1) * 100)}%)`
}

const Vignette: React.FC<{ v: number }> = ({ v }) => (
  <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(ellipse at center, rgba(0,0,0,0) ${Math.round(62 - v * 22)}%, rgba(0,0,0,${(0.25 + v * 0.7).toFixed(2)}) 100%)` }} />
)

function audioFade(c: Clip, t: number): number {
  let g = 1
  if (c.audio.fadeIn > 0) g *= Math.min(1, t / c.audio.fadeIn)
  if (c.audio.fadeOut > 0) g *= Math.min(1, Math.max(0, (c.duration - t) / c.audio.fadeOut))
  return g
}

const AudioClip: React.FC<{ clip: Clip; media: MediaAsset; fps: number; muted: boolean }> = ({ clip: c, media, fps, muted }) => (
  <Html5Audio
    src={media.url} trimBefore={Math.round(c.in * fps)} playbackRate={c.speed} muted={muted || c.audio.muted}
    volume={(f: number) => Math.min(1, c.audio.volume * audioFade(c, f / fps))} acceptableTimeShiftInSeconds={0.4}
  />
)

// ───────────────────────── text + captions ─────────────────────────
const fontStack = (f: string) => `'${f}', 'Noto Sans Sinhala', 'Inter', sans-serif`
const strokeCss = (w: number, color: string): React.CSSProperties => (w > 0 ? { WebkitTextStroke: `${w * 2}px ${color}`, paintOrder: 'stroke fill' } : {})

const TextClip: React.FC<{ clip: Clip; W: number; H: number; fps: number; noWrap?: boolean }> = ({ clip: c, W, H, fps, noWrap }) => {
  const frame = useCurrentFrame()
  const t = frame / fps
  const tx = c.text!
  const s = tx.style
  const sc = Math.min(W, H) / 1080
  let opacity = c.transform.opacity, scale = c.transform.scale, dy = 0
  let content = s.uppercase ? tx.content.toLocaleUpperCase() : tx.content
  switch (tx.animation) {
    case 'fade': opacity *= Math.min(1, t / 0.25) * Math.min(1, (c.duration - t) / 0.25); break
    case 'pop': scale *= 0.6 + 0.4 * ease(Math.min(1, t / 0.2)); break
    case 'slide-up': { const p = ease(Math.min(1, t / 0.35)); dy = (1 - p) * 60 * sc; opacity *= Math.min(1, t / 0.2) * Math.min(1, (c.duration - t) / 0.15); break }
    case 'typewriter': { const chars = [...content]; const reveal = Math.min(c.duration * 0.6, chars.length * 0.05); content = chars.slice(0, Math.ceil(chars.length * Math.min(1, t / reveal))).join(''); break }
  }
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{
        position: 'absolute', left: '50%', top: '50%', width: noWrap ? 'max-content' : px(W * 0.82), textAlign: s.align, opacity,
        transform: `translate(-50%, -50%) translate(${c.transform.x * W}px, ${c.transform.y * H + dy}px) rotate(${c.transform.rotation}deg) scale(${scale})`,
        fontFamily: fontStack(s.font), fontSize: px(s.size * sc), fontWeight: s.weight, color: s.color, lineHeight: s.lineSpacing, whiteSpace: noWrap ? 'pre' : 'pre-wrap',
        ...strokeCss(s.outlineWidth * sc, s.outlineColor),
        textShadow: textShadowCss(s, sc),
      }}>
        <span data-text-id={c.id} style={s.box ? { background: hexA(s.boxColor, s.boxOpacity), padding: '0.12em 0.4em', borderRadius: '0.18em', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } : undefined}>{content}</span>
      </div>
    </AbsoluteFill>
  )
}

function textShadowCss(s: TextStyle, sc: number): string | undefined {
  const layers: string[] = []
  const g = (s.glow ?? 0) * sc
  if (g > 0 && !s.box) { const col = s.glowColor ?? '#ffffff'; layers.push(`0 0 ${g * 0.35}px ${col}`, `0 0 ${g * 0.8}px ${col}`, `0 0 ${g * 1.6}px ${col}`) }
  if (s.shadow > 0) layers.push(`0 ${s.shadow * sc}px ${s.shadow * 1.6 * sc}px ${s.shadowColor}b0`)
  return layers.length ? layers.join(', ') : undefined
}

export function hexA(hex: string, a: number): string {
  const m = hex.match(/^#([0-9a-f]{6})/i)
  if (!m) return `rgba(0,0,0,${a})`
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

export const CaptionLayer: React.FC<{ captions: CaptionTrack; W: number; H: number; t: number }> = ({ captions, W, H, t }) => {
  const st = captions.style
  const pages = useMemo(() => cuesToPages(captions.cues, st), [captions.cues, st.maxWordsPerLine, st.maxLines])
  const page = pageAt(pages, t)
  if (!page || !captions.visible) return null
  const sc = Math.min(W, H) / 1080
  const since = t - page.start
  let scale = 1, opacity = 1
  if (st.animation === 'pop') scale = 0.78 + 0.22 * ease(Math.min(1, since / 0.14))
  if (st.animation === 'fade') opacity = Math.min(1, since / 0.14) * Math.min(1, (page.end - t) / 0.14)
  if (st.animation === 'word-highlight' || st.animation === 'word-by-word') {
    const firstWord = page.lines[0][0]
    if (t - firstWord.start < 0.12 || since < 0.12) scale = 0.85 + 0.15 * ease(Math.min(1, since / 0.12))
  }
  const words = page.lines.flat()
  const activeIdx = words.findIndex((w) => t >= w.start && t < w.end)
  // With a background box the caption is drawn twice with identical layout: first only the boxes, then only the text. That way a
  // box can never cover the text of the line above it (same layering as the FFmpeg export, where all boxes sit under all text).
  const block = (pass: 'box' | 'text') => {
    let idx = 0
    const boxPass = pass === 'box'
    return (
      <div key={pass} style={{
        position: 'absolute', left: `${50 + (st.positionX ?? 0) * 100}%`, top: px(st.positionY * H), width: px(W * 0.92), textAlign: 'center', opacity, letterSpacing: st.letterSpacing ? px(st.letterSpacing * sc) : undefined,
        transform: `translate(-50%, -100%) scale(${scale})`, transformOrigin: '50% 100%',
        fontFamily: fontStack(st.font), fontSize: px(st.size * sc), fontWeight: st.weight, lineHeight: st.lineSpacing, color: boxPass ? 'transparent' : st.color,
        ...(boxPass ? {} : strokeCss(st.outlineWidth * sc, st.outlineColor)),
        textShadow: boxPass ? undefined : captionShadowCss(st, sc),
      }}>
        {page.lines.map((line, li) => {
          const rendered = line.map((w) => {
            const i = idx++
            if (st.animation === 'word-by-word' && i > activeIdx && !(activeIdx === -1 && t >= w.start)) return null
            let color: string | undefined
            if (w.key) color = st.keywordColor ?? st.highlightColor
            if (st.animation === 'word-highlight' && i === activeIdx) color = st.highlightColor
            if (st.animation === 'karaoke' && t >= w.start) color = st.highlightColor
            const txt = st.uppercase ? w.text.toLocaleUpperCase() : w.text
            const grow = st.animation === 'word-highlight' && i === activeIdx && (st.highlightScale ?? 1) > 1
            const k = w.key && (st.keywordScale ?? 1) > 1 ? st.keywordScale! : 1
            const scaleBy = Math.max(grow ? st.highlightScale! : 1, k)
            return <span key={i} style={color || scaleBy > 1 ? { color: boxPass ? 'transparent' : color, ...(scaleBy > 1 ? { display: 'inline-block', transform: `scale(${scaleBy})` } : {}) } : undefined}>{txt} </span>
          })
          if (rendered.every((x) => x === null)) return null
          return (
            <div key={li}>
              <span data-caption-text={boxPass ? undefined : ''} style={st.box ? { background: boxPass ? hexA(st.boxColor, st.boxOpacity) : undefined, padding: st.boxPadding !== undefined ? px(st.boxPadding * sc) : '0.1em 0.4em', borderRadius: px((st.boxRadius ?? st.size * 0.2) * sc), boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } : undefined}>{rendered}</span>
            </div>
          )
        })}
      </div>
    )
  }
  return <AbsoluteFill style={{ pointerEvents: 'none' }}>{st.box && block('box')}{block('text')}</AbsoluteFill>
}

function captionShadowCss(st: CaptionTrack['style'], sc: number): string | undefined {
  const layers: string[] = []
  const g = (st.glow ?? 0) * sc
  if (g > 0 && !st.box) { const col = st.glowColor ?? '#ffffff'; layers.push(`0 0 ${g * 0.35}px ${col}`, `0 0 ${g * 0.8}px ${col}`, `0 0 ${g * 1.6}px ${col}`) }
  if (st.shadow > 0 && !st.box) layers.push(`0 ${st.shadow * sc}px ${st.shadow * 1.6 * sc}px ${hexA(st.shadowColor ?? '#000000', 0.65)}`)
  return layers.length ? layers.join(', ') : undefined
}

function pageAt(pages: CaptionPage[], t: number): CaptionPage | null {
  let lo = 0, hi = pages.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (t < pages[mid].start) hi = mid - 1
    else if (t >= pages[mid].end) lo = mid + 1
    else return pages[mid]
  }
  return null
}

/** Emoji stickers above the captions (bundled Twemoji artwork, identical in preview and export). */
export const EmojiLayer: React.FC<{ captions: CaptionTrack; W: number; H: number; t: number }> = ({ captions, W, H, t }) => {
  const placements = useMemo(() => emojiPlacements(captions.cues, captions.style, W, H), [captions.cues, captions.style, W, H])
  if (!captions.visible) return null
  const live = placements.filter((e) => t >= e.start && t < e.end)
  if (!live.length) return null
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {live.map((e) => {
        const since = t - e.start
        const pop = since < 0.22 ? 0.45 + 0.67 * ease(Math.min(1, since / 0.16)) - (since > 0.16 ? 0.12 * ((since - 0.16) / 0.06) : 0) : 1
        const opacity = Math.min(1, since / 0.08) * Math.min(1, (e.end - t) / 0.15)
        return <img key={`${e.emoji}-${e.start}`} src={emojiUrl(e.emoji)} alt="" draggable={false} style={{ position: 'absolute', left: e.cx - e.size / 2, top: e.top, width: e.size, height: e.size, opacity, transform: `scale(${pop})` }} />
      })}
    </AbsoluteFill>
  )
}

const CaptionsFromFrame: React.FC<{ captions: CaptionTrack; W: number; H: number; fps: number }> = ({ captions, W, H, fps }) => {
  const frame = useCurrentFrame()
  return <CaptionLayer captions={captions} W={W} H={H} t={frame / fps} />
}
const EmojiFromFrame: React.FC<{ captions: CaptionTrack; W: number; H: number; fps: number }> = ({ captions, W, H, fps }) => {
  const frame = useCurrentFrame()
  return <EmojiLayer captions={captions} W={W} H={H} t={frame / fps} />
}

/** The same sticker edge the export draws around the person. */
const OutlineFilter: React.FC<{ id: string; radius: number; color: string }> = ({ id, radius, color }) => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
    <filter id={id} colorInterpolationFilters="sRGB" x="-10%" y="-10%" width="120%" height="120%">
      <feComponentTransfer in="SourceAlpha" result="hard"><feFuncA type="discrete" tableValues="0 1" /></feComponentTransfer>
      <feGaussianBlur in="hard" stdDeviation={radius / 2} result="soft" />
      <feComponentTransfer in="soft" result="grown"><feFuncA type="linear" slope="40" intercept={-120 / 255} /></feComponentTransfer>
      <feFlood floodColor={color} />
      <feComposite in2="grown" operator="in" result="edge" />
      <feMerge><feMergeNode in="edge" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
  </svg>
)

const outlineShadow = (r: number, color: string) => [[r, 0], [-r, 0], [0, -r], [0, r]].map(([x, y]) => `drop-shadow(${x}px ${y}px 0 ${color})`).join(' ')

// ───────────────────────── composition root ─────────────────────────
export const VirelloComposition: React.FC<CompProps> = ({ project, media }) => {
  const { width: W, height: H, fps } = useVideoConfig()
  const trackIdx = useMemo(() => new Map(project.tracks.map((t, i) => [t.id, i])), [project.tracks])
  const track = (id: string) => project.tracks.find((t) => t.id === id)
  const visual = useMemo(() => project.clips
    .filter((c) => c.type === 'video' || c.type === 'image' || c.type === 'background')
    .filter((c) => !track(c.trackId)?.hidden)
    .sort((a, b) => (trackIdx.get(a.trackId)! - trackIdx.get(b.trackId)!) || a.start - b.start), [project.clips, project.tracks]) // eslint-disable-line
  const audio = project.clips.filter((c) => c.type === 'audio')
  const texts = project.clips.filter((c) => c.type === 'text' && c.text && !track(c.trackId)?.hidden)
  const frames = (c: Clip) => ({ from: Math.round(c.start * fps), durationInFrames: Math.max(1, Math.round(c.duration * fps)) })

  const picture = (c: Clip) => (
    <Sequence key={c.id} {...frames(c)} premountFor={fps}>
      <AbsoluteFill>
        <VisualClip clip={c} media={c.mediaId ? media[c.mediaId] : undefined} cutoutMedia={c.cutout ? media[c.cutout.previewMediaId] : undefined} W={W} H={H} fps={fps} muted={!!track(c.trackId)?.muted} />
      </AbsoluteFill>
    </Sequence>
  )

  const layers = behindLayers(project, visual)
  const playing = useEditor((s) => s.playing)
  const notOnTop = (c: Clip) => !c.onTop || isBehind(project, c)
  const captions = project.captions && project.captions.cues.length > 0 ? project.captions : null
  const capsBehind = captionsBehind(project)

  return (
    <AbsoluteFill style={{ background: project.settings.background }}>
      <GradeDefs clips={[...visual, ...layers.subjects.map((s) => s.clip)]} />
      {layers.under.filter(notOnTop).map(picture)}
      {layers.behind.map(picture)}
      {texts.filter((c) => isBehind(project, c)).map((c) => <Sequence key={c.id} {...frames(c)} layout="none"><TextClip clip={c} W={W} H={H} fps={fps} noWrap /></Sequence>)}
      {captions && capsBehind && <CaptionsFromFrame captions={captions} W={W} H={H} fps={fps} />}
      {layers.subjects.map(({ clip: c, outline, color }) => {
        const radius = outline * (Math.min(W, H) / 1080)
        return (
          <Sequence key={c.id} {...frames(c)} premountFor={fps}>
            {radius > 0 && !playing && <OutlineFilter id={`ol-${c.id}`} radius={radius} color={color} />}
            {/* the exact sticker edge is too slow to redraw every frame: while playing, a GPU shadow stands in for it */}
            <AbsoluteFill style={{ filter: radius > 0 ? (playing ? outlineShadow(radius, color) : `url(#ol-${c.id})`) : undefined }}>
              <VisualClip clip={c} media={media[c.mediaId!]} cutoutMedia={media[c.cutout!.previewMediaId]} W={W} H={H} fps={fps} muted tight />
            </AbsoluteFill>
          </Sequence>
        )
      })}
      {layers.over.filter(notOnTop).map(picture)}
      {audio.map((c) => {
        const m = c.mediaId ? media[c.mediaId] : undefined
        return m ? <Sequence key={c.id} {...frames(c)} premountFor={Math.round(fps / 2)}><AudioClip clip={c} media={m} fps={fps} muted={!!track(c.trackId)?.muted} /></Sequence> : null
      })}
      {texts.filter((c) => !isBehind(project, c)).map((c) => <Sequence key={c.id} {...frames(c)} layout="none"><TextClip clip={c} W={W} H={H} fps={fps} /></Sequence>)}
      {captions && !capsBehind && <CaptionsFromFrame captions={captions} W={W} H={H} fps={fps} />}
      {captions && <EmojiFromFrame captions={captions} W={W} H={H} fps={fps} />}
      {visual.filter((c) => !notOnTop(c)).map(picture)}
    </AbsoluteFill>
  )
}
