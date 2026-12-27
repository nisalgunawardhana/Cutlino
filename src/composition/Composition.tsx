// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useMemo } from 'react'
import { AbsoluteFill, Html5Audio, Html5Video, Img, Sequence, useCurrentFrame, useVideoConfig } from 'remotion'
import type { CaptionTrack, Clip, Light, MediaAsset, Project, TextStyle } from '@shared/types'
import { gradeToPreview, gradeKey, previewActive } from '@shared/grade'
import { useEditor } from '../store/editor'
import { cuesToPages, emojiPlacements, type CaptionPage } from '@shared/captions'
import { emojiUrl } from '@shared/emoji'
import { reframeAt } from '@shared/timeline'
import { lightSize, paintLights, visibleArea, type Area } from '@shared/lights'
import { behindLayers, captionsBehind, isBehind } from '@shared/behind'
import { paintFrame, type FrameStyle } from '@shared/frame'
import { applyDissolves, hasHsl, keyValue, paintMask, regionAt } from '@shared/effects'
import type { Mask } from '@shared/types'
import { usePixelCanvas } from './PixelCanvas'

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

// ───────────────────────── masks ─────────────────────────
const maskUrls = new Map<string, string>()
/** The mask the export uses, as a CSS mask image (painted small; the browser stretches it to the picture). */
export function maskUrl(m: Mask, w: number, h: number): string {
  const k = Math.min(1, 480 / Math.max(w, h))
  const mw = Math.max(2, Math.round(w * k)), mh = Math.max(2, Math.round(h * k))
  const key = `${JSON.stringify(m)}:${mw}x${mh}`
  let url = maskUrls.get(key)
  if (!url) {
    const alpha = paintMask(m, mw, mh)
    const canvas = document.createElement('canvas')
    canvas.width = mw; canvas.height = mh
    const img = new ImageData(mw, mh)
    for (let i = 0; i < alpha.length; i++) img.data[i * 4 + 3] = alpha[i]
    canvas.getContext('2d')!.putImageData(img, 0, 0)
    if (maskUrls.size > 60) maskUrls.clear()
    maskUrls.set(key, (url = canvas.toDataURL()))
  }
  return url
}
const maskCss = (m: Mask | null | undefined, w: number, h: number): React.CSSProperties =>
  m ? { maskImage: `url(${maskUrl(m, w, h)})`, maskSize: '100% 100%', WebkitMaskImage: `url(${maskUrl(m, w, h)})`, WebkitMaskSize: '100% 100%' } : {}

/** A picture that goes through the pixel renderer: the source plays hidden and every frame is redrawn on a canvas. */
const Pixels: React.FC<{ clip: Clip; image?: string; video?: (onFrame: (f: CanvasImageSource) => void, style: React.CSSProperties) => React.ReactNode; style: React.CSSProperties }> = ({ clip: c, image, video, style }) => {
  const { canvas, draw } = usePixelCanvas(c.chroma, c.grade, hasHsl(c.grade))
  const hidden: React.CSSProperties = { ...style, opacity: 0 }
  return (
    <>
      {image ? <Img src={image} style={hidden} onLoad={(e: React.SyntheticEvent<HTMLImageElement>) => draw(e.currentTarget)} /> : video!(draw, hidden)}
      <canvas ref={canvas} style={style} />
    </>
  )
}

/** The background lights, screened over the background and under the person. */
const Lights: React.FC<{ lights: Light[]; srcW: number; srcH: number; area: Area; style: React.CSSProperties }> = ({ lights, srcW, srcH, area, style }) => {
  const ref = React.useRef<HTMLCanvasElement>(null)
  const { w, h } = lightSize(srcW, srcH, 640)
  const key = JSON.stringify([lights, w, h, area])
  React.useLayoutEffect(() => {
    ref.current?.getContext('2d')?.putImageData(new ImageData(paintLights(lights, w, h, area, 4), w, h), 0, 0)
  }, [key])
  return <canvas ref={ref} width={w} height={h} style={{ ...style, mixBlendMode: 'screen' }} />
}

const VisualClip: React.FC<{ clip: Clip; media?: MediaAsset; cutoutMedia?: MediaAsset; backdropMedia?: MediaAsset; level?: number; W: number; H: number; fps: number; muted: boolean; tight?: boolean }> = ({ clip: c0, media, cutoutMedia, backdropMedia, level = 1, W, H, fps, muted, tight }) => {
  const frame = useCurrentFrame()
  const detail = useEditor((s) => s.fxPreview)
  const t = frame / fps
  // animated values replace the fixed ones for this frame
  const c = c0.keys ? { ...c0, transform: { ...c0.transform, x: keyValue(c0, 'x', t, c0.transform.x), y: keyValue(c0, 'y', t, c0.transform.y), scale: keyValue(c0, 'scale', t, c0.transform.scale), opacity: keyValue(c0, 'opacity', t, c0.transform.opacity) } } : c0
  const tr = c.transform
  const span = c.duration * c.speed

  // transitions
  let opacity = tr.opacity, dx = 0, dy = 0, zoom = 1
  const tin = c.transitionIn, tout = c.transitionOut
  if (tin) {
    const p = ease(Math.min(1, t / tin.duration))
    if (tin.type === 'fade' || tin.type === 'dissolve') opacity *= p
    else if (tin.type === 'zoom') { opacity *= p; zoom *= 1.15 - 0.15 * p }
    else if (p < 1) { const d = 1 - p; if (tin.type === 'slide-left') dx += W * d; if (tin.type === 'slide-right') dx -= W * d; if (tin.type === 'slide-up') dy += H * d; if (tin.type === 'slide-down') dy -= H * d }
  }
  if (tout) {
    const p = ease(Math.min(1, Math.max(0, (t - (c.duration - tout.duration)) / tout.duration)))
    if (tout.type === 'fade' || tout.type === 'zoom' || tout.type === 'dissolve') opacity *= 1 - p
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

  const volume = (f: number) => Math.min(1, keyValue(c0, 'volume', f / fps, c.audio.volume) * level * audioFade(c, f / fps))
  const shift = tight || c.backdrop ? 0.08 : 0.4
  const video = (src: string, style: React.CSSProperties, silent: boolean, onFrame?: (f: CanvasImageSource) => void) => (
    <Html5Video src={src} trimBefore={trimBefore} playbackRate={c.speed} muted={silent} volume={volume} style={style} onVideoFrame={onFrame} pauseWhenBuffering acceptableTimeShiftInSeconds={shift} />
  )
  const src = media.kind === 'image' ? media.url : mediaSrc(srcMedia, !useCutout)
  const silent = muted || c.audio.muted
  const main = (style: React.CSSProperties) => {
    if (c.chroma || hasHsl(c.grade)) return media.kind === 'image' ? <Pixels clip={c} image={src} style={style} /> : <Pixels clip={c} style={style} video={(onFrame, hidden) => video(src, hidden, silent, onFrame)} />
    return media.kind === 'image' ? <Img src={src} style={style} /> : video(src, style, silent)
  }
  // the chosen background behind the cut-out person
  const behind = (style: React.CSSProperties) => {
    const b = c.backdrop!
    const sc = Math.min(W, H) / 1080
    const blur = b.color ? 0 : b.blur * 40 * sc
    const look: React.CSSProperties = { ...style, filter: `${blur ? `blur(${blur}px) ` : ''}brightness(${1 + b.brightness}) saturate(${1 + b.saturation})`, ...(blur ? { transform: `scale(${1 + (3 * blur) / Math.min(W, H)})` } : {}) }
    if (b.color) return <div style={{ ...style, background: b.color, filter: `brightness(${1 + b.brightness}) saturate(${1 + b.saturation})` }} />
    if (b.mediaId && backdropMedia) return backdropMedia.kind === 'image' ? <Img src={backdropMedia.url} style={{ ...look, objectFit: 'cover' }} /> : <Html5Video src={mediaSrc(backdropMedia)} muted loop style={{ ...look, objectFit: 'cover' }} />
    return media.kind === 'image' ? <Img src={media.url} style={look} /> : <Html5Video src={mediaSrc(media)} trimBefore={Math.max(0, Math.round(c.in * fps))} playbackRate={c.speed} muted style={look} pauseWhenBuffering acceptableTimeShiftInSeconds={shift} />
  }
  const lit = c.backdrop?.lights
  const el = (style: React.CSSProperties) => (c.backdrop && useCutout ? <>
    {behind(style)}
    {!!lit?.length && <Lights lights={lit} srcW={srcW} srcH={srcH} area={visibleArea(c, srcW, srcH, W, H)} style={style} />}
    {main(style)}
  </> : main(style))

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
      <AbsoluteFill style={{ overflow: 'hidden', opacity, filter, ...maskCss(c.mask, W, H) }}>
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
      <Framed style={c.frame} time={c.start + t} w={Math.round(bw)} h={Math.round(bh)} wrapper={{ position: 'absolute', opacity, filter }} move={`translate(${tr.x * W + dx}px, ${tr.y * H + dy}px) rotate(${tr.rotation}deg) scale(${zoom})`}>
        <div style={{ width: '100%', height: '100%', overflow: 'hidden', transform: flip, position: 'relative', ...maskCss(c.mask, Math.round(bw), Math.round(bh)) }}>
          {el({ position: 'absolute', width: px(bw / Math.max(0.05, 1 - cr.l - cr.r)), height: px(bh / Math.max(0.05, 1 - cr.t - cr.b)), left: px((-cr.l * bw) / Math.max(0.05, 1 - cr.l - cr.r)), top: px((-cr.t * bh) / Math.max(0.05, 1 - cr.t - cr.b)), objectFit: 'fill' })}
          {vig > 0 && <Vignette v={vig} />}
        </div>
      </Framed>
    )
  }
  const fullW = bw / Math.max(0.05, 1 - cr.l - cr.r), fullH = bh / Math.max(0.05, 1 - cr.t - cr.b)
  return (
    <div style={{ ...wrapperBase, width: px(bw), height: px(bh), transform: `translate(-50%, -50%) ${common}`, ...maskCss(c.mask, Math.round(bw), Math.round(bh)) }}>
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

const spun = (deg: number, seconds: number): React.CSSProperties => (deg ? { filter: `hue-rotate(${(seconds * deg) % 360}deg)` } : {})

/** The picture stays centred where the clip is; the frame is drawn around it. */
const Framed: React.FC<{ style: FrameStyle; w: number; h: number; time: number; wrapper: React.CSSProperties; move: string; children: React.ReactNode }> = ({ style, w, h, time, wrapper, move, children }) => {
  const { url, geo } = frameImage(style, Math.max(2, w), Math.max(2, h))
  const cx = geo.left + w / 2, cy = geo.top + h / 2
  const paint = <img src={url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', ...spun(geo.spin, time) }} />
  return (
    <div style={{ ...wrapper, left: `calc(50% - ${cx}px)`, top: `calc(50% - ${cy}px)`, width: geo.width, height: geo.height, transformOrigin: `${cx}px ${cy}px`, transform: move }}>
      {!geo.over && paint}
      <div style={{ position: 'absolute', left: geo.left, top: geo.top, width: w, height: h, borderRadius: geo.inner || undefined, overflow: geo.inner ? 'hidden' : undefined }}>{children}</div>
      {geo.over && paint}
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

const AudioClip: React.FC<{ clip: Clip; media: MediaAsset; fps: number; muted: boolean; level: number }> = ({ clip: c, media, fps, muted, level }) => (
  <Html5Audio
    src={media.url} trimBefore={Math.round(c.in * fps)} playbackRate={c.speed} muted={muted || c.audio.muted}
    volume={(f: number) => Math.min(1, keyValue(c, 'volume', f / fps, c.audio.volume) * level * audioFade(c, f / fps))} acceptableTimeShiftInSeconds={0.4}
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
  let opacity = c.transform.opacity, scale = c.transform.scale, dx = 0, dy = 0, blur = 0
  let content = s.uppercase ? tx.content.toLocaleUpperCase() : tx.content
  switch (tx.animation) {
    case 'fade': opacity *= Math.min(1, t / 0.25) * Math.min(1, (c.duration - t) / 0.25); break
    case 'pop': scale *= 0.6 + 0.4 * ease(Math.min(1, t / 0.2)); break
    case 'slide-up': { const p = ease(Math.min(1, t / 0.35)); dy = (1 - p) * 60 * sc; opacity *= Math.min(1, t / 0.2) * Math.min(1, (c.duration - t) / 0.15); break }
    case 'slide-down': case 'slide-left': case 'slide-right': {
      const off = 1 - ease(Math.min(1, t / 0.35))
      if (tx.animation === 'slide-down') dy = -off * 60 * sc
      else dx = (tx.animation === 'slide-left' ? 1 : -1) * off * 90 * sc
      opacity *= Math.min(1, t / 0.2) * Math.min(1, (c.duration - t) / 0.15); break
    }
    case 'zoom-out': scale *= 1.5 - 0.5 * ease(Math.min(1, t / 0.3)); opacity *= Math.min(1, t / 0.15); break
    case 'blur-in': blur = (1 - Math.min(1, t / 0.35)) * 16 * sc; opacity *= Math.min(1, t / 0.25); break
    case 'typewriter': { const chars = [...content]; const reveal = Math.min(c.duration * 0.6, chars.length * 0.05); content = chars.slice(0, Math.ceil(chars.length * Math.min(1, t / reveal))).join(''); break }
  }
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{
        position: 'absolute', left: '50%', top: '50%', width: noWrap ? 'max-content' : px(W * 0.82), textAlign: s.align, opacity,
        transform: `translate(-50%, -50%) translate(${c.transform.x * W + dx}px, ${c.transform.y * H + dy}px) rotate(${c.transform.rotation}deg) scale(${scale})`,
        filter: blur > 0 ? `blur(${blur}px)` : undefined,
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

// ───────────────────────── adjustment layers ─────────────────────────
/** Filters whatever is already drawn underneath, over the whole frame or one (moving) area. */
const Adjustment: React.FC<{ clip: Clip; W: number; H: number; fps: number }> = ({ clip: c, W, H, fps }) => {
  const t = useCurrentFrame() / fps
  const sc = Math.min(W, H) / 1080
  const r = c.region
  const filters: string[] = []
  if (previewActive(c.grade, true)) filters.push(`url(#g-${c.id})`)
  // blocks cannot be drawn this way, so a strong blur stands in for them until export
  const blur = c.blur * 40 * sc + (r ? r.pixelate * 40 * sc : 0)
  if (blur) filters.push(`blur(${blur}px)`)
  const backdropFilter = filters.join(' ') || undefined
  let area: React.CSSProperties = { inset: 0 }
  if (r) {
    const { cx, cy } = regionAt(r, t)
    const w = r.w * W, h = r.h * H
    const inner = r.shape === 'ellipse' ? 1 : 1 - (2 * r.feather * Math.min(w, h)) / w
    area = { left: cx * W - w / 2, top: cy * H - h / 2, width: w, height: h, ...maskCss({ shape: r.shape, x: 0.5, y: 0.5, w: inner, h: inner, feather: r.feather, invert: false }, Math.round(w), Math.round(h)) }
  }
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', ...area, backdropFilter, WebkitBackdropFilter: backdropFilter }}>
        {c.grade.vignette > 0 && <Vignette v={c.grade.vignette} />}
      </div>
      {c.frame && <img src={frameImage(c.frame, W, H).url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', ...spun(frameImage(c.frame, W, H).geo.spin, c.start + t) }} />}
    </AbsoluteFill>
  )
}

// ───────────────────────── composition root ─────────────────────────
export const VirelloComposition: React.FC<CompProps> = ({ project: source, media }) => {
  const { width: W, height: H, fps } = useVideoConfig()
  const project = useMemo(() => ({ ...source, clips: applyDissolves(source.clips) }), [source])
  const level = (id: string) => project.tracks.find((t) => t.id === id)?.volume ?? 1
  const trackIdx = useMemo(() => new Map(project.tracks.map((t, i) => [t.id, i])), [project.tracks])
  const track = (id: string) => project.tracks.find((t) => t.id === id)
  const visual = useMemo(() => project.clips
    .filter((c) => c.type === 'video' || c.type === 'image' || c.type === 'background' || c.type === 'adjustment')
    .filter((c) => !track(c.trackId)?.hidden)
    .sort((a, b) => (trackIdx.get(a.trackId)! - trackIdx.get(b.trackId)!) || a.start - b.start), [project.clips, project.tracks]) // eslint-disable-line
  const audio = project.clips.filter((c) => c.type === 'audio')
  const texts = project.clips.filter((c) => c.type === 'text' && c.text && !track(c.trackId)?.hidden)
  const frames = (c: Clip) => ({ from: Math.round(c.start * fps), durationInFrames: Math.max(1, Math.round(c.duration * fps)) })

  const picture = (c: Clip) => (
    <Sequence key={c.id} {...frames(c)} premountFor={fps}>
      {c.type === 'adjustment' ? <Adjustment clip={c} W={W} H={H} fps={fps} /> : <AbsoluteFill>
        <VisualClip clip={c} media={c.mediaId ? media[c.mediaId] : undefined} cutoutMedia={c.cutout ? media[c.cutout.previewMediaId] : undefined} backdropMedia={c.backdrop?.mediaId ? media[c.backdrop.mediaId] : undefined} level={level(c.trackId)} W={W} H={H} fps={fps} muted={!!track(c.trackId)?.muted} />
      </AbsoluteFill>}
    </Sequence>
  )

  const layers = behindLayers(project, visual)
  const playing = useEditor((s) => s.playing)
  const notOnTop = (c: Clip) => !c.onTop || c.type === 'adjustment' || isBehind(project, c)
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
        return m ? <Sequence key={c.id} {...frames(c)} premountFor={Math.round(fps / 2)}><AudioClip clip={c} media={m} fps={fps} muted={!!track(c.trackId)?.muted} level={level(c.trackId)} /></Sequence> : null
      })}
      {texts.filter((c) => !isBehind(project, c)).map((c) => <Sequence key={c.id} {...frames(c)} layout="none"><TextClip clip={c} W={W} H={H} fps={fps} /></Sequence>)}
      {captions && !capsBehind && <CaptionsFromFrame captions={captions} W={W} H={H} fps={fps} />}
      {captions && <EmojiFromFrame captions={captions} W={W} H={H} fps={fps} />}
      {project.extraCaptions?.map((track, i) => <CaptionsFromFrame key={i} captions={track} W={W} H={H} fps={fps} />)}
      {visual.filter((c) => !notOnTop(c)).map(picture)}
    </AbsoluteFill>
  )
}
