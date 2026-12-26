/**
 * Project → FFmpeg `filter_complex` compiler.
 *
 * The exported file is produced entirely by FFmpeg from the original (full-resolution) media —
 * never from the browser preview or the proxies. Every clip becomes a filter chain:
 *   trim/seek → speed → (matte alphamerge) → crop → fit/reframe → flip/rotate → grade → blur → fades/opacity → overlay
 * Audio is mixed separately (volume, fades, denoise, voice enhance, ducking).
 * Captions and text overlays are rendered by libass (see ass.ts) as the last video step.
 */
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { applyCommand } from '../../shared/commands'
import { paintFrame } from '../../shared/frame'
import { gradeToFfmpeg } from '../../shared/grade'
import { clipEnd, projectDuration, reframeAt } from '../../shared/timeline'
import type { Clip, ExportOptions, MediaAsset, Project } from '../../shared/types'
import { media as mediaStore } from '../store'
import { alphaDecoder } from '../ffmpeg'
import { buildAss, type CaptionMeasure } from './ass'
import { behindLayers, captionsBehind, isBehind, type Subject } from '../../shared/behind'
import { emScale } from './fontmetrics'
import { emojiPlacements } from '../../shared/captions'
import { emojiFileName } from '../../shared/emoji'
import { DATA_DIR, ROOT } from '../config'
import { threads } from '../system'
import { sliceClip, type Window } from './segments'
import { hardwareVideoArgs, type HardwareKind } from './encoders'

export interface RenderPlan {
  args: string[]
  duration: number
  filterGraph: string
  assText: string | null
}

const n = (x: number, d = 4) => Number(x.toFixed(d)).toString()
const even = (x: number) => Math.max(2, Math.round(x / 2) * 2)
const hexColor = (c: string) => {
  const m = c.trim().match(/^#([0-9a-f]{6}|[0-9a-f]{3})(?:[0-9a-f]{2})?$/i)
  if (!m) return '0x000000'
  let h = m[1]
  if (h.length === 3) h = h.split('').map((x) => x + x).join('')
  return `0x${h}`
}

class Chain {
  private i = 0
  constructor(private lines: string[], private prefix: string, public cur: string) {}
  private next() { return `${this.prefix}${++this.i}` }
  f(filter: string) { const out = this.next(); this.lines.push(`[${this.cur}]${filter}[${out}]`); this.cur = out; return this }
  /** custom segment: template with {in} and {out} placeholders; may reference extra labels */
  raw(tpl: string) { const out = this.next(); this.lines.push(tpl.replaceAll('{in}', `[${this.cur}]`).replaceAll('{out}', `[${out}]`)); this.cur = out; return this }
}

/** CSS-compatible gradient geometry (0° = bottom→top, 90° = left→right) in pixels, including the stop position / radial centre. */
function gradientGeometry(bg: Extract<NonNullable<Clip['background']>, { kind: 'gradient' }>, W: number, H: number) {
  // FFmpeg's gradients source only accepts non-negative integer coordinates, so the gradient is drawn on a canvas with a margin and cropped back.
  const shift = (g: { x0: number; y0: number; x1: number; y1: number; radial: boolean }) => {
    const m = Math.max(0, Math.ceil(-Math.min(g.x0, g.x1, g.y0, g.y1))) + 2
    return { ...g, x0: g.x0 + m, y0: g.y0 + m, x1: g.x1 + m, y1: g.y1 + m, m, cw: even(W + 2 * m), ch: even(H + 2 * m) }
  }
  if (bg.shape === 'radial') {
    const cx = (bg.cx ?? 0.5) * W, cy = (bg.cy ?? 0.5) * H, r = Math.max(8, (bg.radius ?? 0.8) * Math.max(W, H) * (bg.stop ?? 1))
    return shift({ x0: cx, y0: cy, x1: cx + r, y1: cy, radial: true })
  }
  const a = (bg.angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a)
  const L = Math.abs(W * dx) + Math.abs(H * dy), stop = bg.stop ?? 1
  const sx = W / 2 - (dx * L) / 2, sy = H / 2 - (dy * L) / 2
  return shift({ x0: sx, y0: sy, x1: sx + dx * L * stop, y1: sy + dy * L * stop, radial: false })
}

/** Copies the RNNoise model next to the filter script; false when the model has not been downloaded (`npm run setup`). */
function ensureRnnoise(jobDir: string): boolean {
  const src = resolve(ROOT, 'models', 'rnnoise.rnnn')
  if (!existsSync(src)) return false
  const dst = resolve(jobDir, 'rnnoise.rnnn')
  if (!existsSync(dst)) copyFileSync(src, dst)
  return true
}

const atempoChain = (speed: number): string[] => {
  if (Math.abs(speed - 1) < 1e-3) return []
  const out: string[] = []
  let s = speed
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5 }
  while (s > 2) { out.push('atempo=2.0'); s /= 2 }
  out.push(`atempo=${n(s, 5)}`)
  return out
}

/** piecewise-linear ffmpeg expression over `t` (clip-local, post-speed seconds) */
function lerpExpr(points: { t: number; v: number }[]): string {
  if (points.length === 1) return n(points[0].v, 5)
  let expr = n(points[points.length - 1].v, 5)
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i], b = points[i + 1]
    const dt = Math.max(1e-3, b.t - a.t)
    expr = `if(lt(t,${n(b.t, 3)}),${n(a.v, 5)}+(${n(b.v - a.v, 5)})*(t-${n(a.t, 3)})/${n(dt, 3)},${expr})`
  }
  return `if(lt(t,${n(points[0].t, 3)}),${n(points[0].v, 5)},${expr})`
}

/** The project as it will really be rendered (an export range is applied as keep_ranges). */
export function effectiveProject(project0: Project, opts: ExportOptions): Project {
  return opts.range && opts.range.end > opts.range.start ? applyCommand(project0, { action: 'keep_ranges', ranges: [opts.range] }) : project0
}

export interface PlanFlags {
  audioOnly?: boolean
  /** pictures only, without an audio track */
  videoOnly?: boolean
  /** render just this stretch of the timeline (frame-aligned, see segments.ts) */
  window?: Window
  /** encoder options for the audio-only mix (default MP3, used by previews) */
  audioArgs?: string[]
  hardware?: HardwareKind | null
  loudnormMeasured?: { i: number; tp: number; lra: number; thresh: number; offset: number }
}

/** Short relative paths keep the command line under the Windows limit (32k characters) on timelines with many clips. */
function inputPath(jobDir: string, m: MediaAsset): string {
  const abs = mediaStore.originalPath(m)
  return abs.startsWith(DATA_DIR + sep) && jobDir.startsWith(DATA_DIR + sep) ? relative(jobDir, abs) : abs
}

export function planRender(project0: Project, opts: ExportOptions, jobDir: string, getMedia: (id: string) => MediaAsset | null, measure?: CaptionMeasure, flags: PlanFlags = {}): RenderPlan {
  const project = effectiveProject(project0, opts)
  const W = even(opts.width), H = even(opts.height), F = opts.fps
  const win = flags.window
  const T0 = win?.from ?? 0
  const D = win ? win.to - win.from : Math.max(0.1, projectDuration(project))
  const inputs: string[][] = []
  const addInput = (a: string[]) => { inputs.push(a); return inputs.length - 1 }
  const lines: string[] = []

  // ───────── canvas ─────────
  const audioOnly = !!flags.audioOnly
  if (!audioOnly) lines.push(`color=c=${hexColor(project.settings.background)}:s=${W}x${H}:r=${F}:d=${n(D, 3)},format=yuv420p[base]`)
  let baseLabel = 'base'

  const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]))
  const visual = audioOnly ? [] : project.clips
    .filter((c) => c.type === 'video' || c.type === 'image' || c.type === 'background')
    .filter((c) => !project.tracks.find((t) => t.id === c.trackId)?.hidden)
    .sort((a, b) => (trackOrder.get(a.trackId)! - trackOrder.get(b.trackId)!) || a.start - b.start)

  const inputCache = new Map<string, number>() // reuse -i for audio+video of same clip
  let lutN = 0

  const layers = behindLayers(project, visual)
  let drawn = 0
  const drawClip = (full: Clip, subject?: Subject) => {
    const c = win ? sliceClip(full, win, F) : full
    if (!c) return
    const ci = drawn++
    const m = c.mediaId ? getMedia(c.mediaId) : null
    if (c.type !== 'background' && !m) return
    const span = c.duration * c.speed
    const L = `c${ci}`
    let srcW = W, srcH = H
    const ch = new Chain(lines, L + '_', '')
    let layerAlpha: string | null = null
    let gradLabel: string | null = null

    // ── source input ──
    if (c.type === 'background') {
      const bg = c.background
      if (bg?.kind === 'gradient') {
        const gm = gradientGeometry(bg, W, H)
        const src = (c0: string, c1: string) => `gradients=s=${gm.cw}x${gm.ch}:r=${F}:c0=${c0}:c1=${c1}:x0=${Math.round(gm.x0)}:y0=${Math.round(gm.y0)}:x1=${Math.round(gm.x1)}:y1=${Math.round(gm.y1)}${gm.radial ? ':type=radial' : ''}:speed=0.00001:nb_colors=2:d=${n(c.duration, 3)}`
        const crop = `crop=${W}:${H}:${gm.m}:${gm.m}`
        const ci0 = addInput(['-f', 'lavfi', '-t', n(c.duration, 3), '-i', src(hexColor(bg.from), hexColor(bg.to))])
        lines.push(`[${ci0}:v]${crop}[gc${ci}]`)
        gradLabel = `gc${ci}`
        const a0 = bg.fromAlpha ?? 1, a1 = bg.toAlpha ?? 1
        if (a0 < 0.999 || a1 < 0.999) {
          const gray = (a: number) => `0x${Math.round(a * 255).toString(16).padStart(2, '0').repeat(3)}`
          const ai = addInput(['-f', 'lavfi', '-t', n(c.duration, 3), '-i', src(gray(a0), gray(a1))])
          lines.push(`[${ai}:v]${crop},setpts=PTS-STARTPTS,format=gray[ga${ci}]`)
          layerAlpha = `ga${ci}`
        }
      } else {
        addInput(['-f', 'lavfi', '-t', n(c.duration, 3), '-i', `color=c=${hexColor(bg?.kind === 'solid' ? bg.color : '#000000')}:s=${W}x${H}:r=${F}:d=${n(c.duration, 3)}`])
      }
      ch.cur = gradLabel ?? `${inputs.length - 1}:v`
      ch.f(`setpts=PTS-STARTPTS`)
      if (layerAlpha) ch.raw(`{in}[${layerAlpha}]alphamerge{out}`)
    } else if (m!.kind === 'image') {
      const idx = addInput(['-loop', '1', '-framerate', String(F), '-t', n(c.duration, 3), '-i', inputPath(jobDir, m!)])
      srcW = m!.width; srcH = m!.height
      ch.cur = `${idx}:v`
      ch.f(`setpts=PTS-STARTPTS`).f(`fps=${F}`)
    } else {
      const idx = addInput([...alphaDecoder(m!), '-ss', n(c.in, 4), '-t', n(span, 4), '-i', inputPath(jobDir, m!)])
      inputCache.set(c.id, idx)
      srcW = m!.width; srcH = m!.height
      ch.cur = `${idx}:v:0`
      ch.f(`setpts=(PTS-STARTPTS)/${n(c.speed, 5)}`).f(`fps=${F}`)
      // background removal matte
      if (c.cutout) {
        const matte = getMedia(c.cutout.matteMediaId)
        if (matte) {
          const mi = addInput(['-ss', n(Math.max(0, c.in - c.cutout.from), 4), '-t', n(span, 4), '-i', inputPath(jobDir, matte)])
          const ml = `m${ci}`
          lines.push(`[${mi}:v:0]setpts=(PTS-STARTPTS)/${n(c.speed, 5)},fps=${F},scale=${srcW}:${srcH}:flags=bicubic,format=gray[${ml}]`)
          ch.raw(`{in}[${ml}]alphamerge{out}`)
        }
      }
    }

    // ── user crop ──
    const cr = c.transform.crop
    if (cr.l + cr.t + cr.r + cr.b > 0.0005) {
      ch.f(`crop=w=iw*${n(1 - cr.l - cr.r, 5)}:h=ih*${n(1 - cr.t - cr.b, 5)}:x=iw*${n(cr.l, 5)}:y=ih*${n(cr.t, 5)}`)
      srcW *= 1 - cr.l - cr.r; srcH *= 1 - cr.t - cr.b
    }

    // ── fit / reframe ──
    const tr = c.transform
    let boxW = W, boxH = H
    if (c.type !== 'background' || c.blur > 0) {
      if (c.reframe && c.type === 'video') {
        const k = Math.max(W / srcW, H / srcH) * c.reframe.zoom
        const cw = even(srcW * k), chh = even(srcH * k)
        const keys = c.reframe.keyframes
          .map((kf) => ({ ...kf, t: kf.t / c.speed }))
          .sort((a, b) => a.t - b.t)
        const thin = keys.length > 80 ? keys.filter((_, i) => i % Math.ceil(keys.length / 80) === 0 || i === keys.length - 1) : keys
        const xe = lerpExpr(thin.map((kf) => ({ t: kf.t, v: Math.min(Math.max(kf.cx * cw - W / 2, 0), cw - W) })))
        const ye = lerpExpr(thin.map((kf) => ({ t: kf.t, v: Math.min(Math.max(kf.cy * chh - H / 2, 0), chh - H) })))
        ch.f(`scale=${cw}:${chh}:flags=bicubic`).f(`crop=${W}:${H}:x='${xe}':y='${ye}'`)
      } else {
        let kx: number, ky: number
        if (tr.fit === 'fill') { kx = W / srcW; ky = H / srcH }
        else { const k = tr.fit === 'cover' ? Math.max(W / srcW, H / srcH) : Math.min(W / srcW, H / srcH); kx = ky = k }
        boxW = even(srcW * kx * tr.scale * (c.blur > 0 ? 1.06 : 1)); boxH = even(srcH * ky * tr.scale * (c.blur > 0 ? 1.06 : 1))
        // text-free clips: scale to display size
        ch.f(`scale=${boxW}:${boxH}:flags=bicubic`)
      }
    }

    // ── flip / rotate ──
    if (tr.flipH) ch.f('hflip')
    if (tr.flipV) ch.f('vflip')
    const rotate = () => {
      if (Math.abs(tr.rotation) <= 0.05) return
      const a = `${n((tr.rotation * Math.PI) / 180, 6)}`
      ch.f('format=rgba').f(`rotate=a=${a}:ow='rotw(${a})':oh='roth(${a})':c=none`)
    }
    // a framed clip is rotated together with its frame, further down
    const frame = (c.type === 'video' || c.type === 'image') && !c.reframe ? c.frame : null
    if (!frame) rotate()

    // the grade filters do not keep transparency, so the person's matte is set aside and put back afterwards
    if (subject) {
      ch.f('format=yuva420p').raw(`{in}split[${L}_k1][${L}_k2];[${L}_k2]alphaextract[${L}_key];[${L}_k1]format=yuv420p{out}`)
    }

    // ── grade ──
    for (const g of gradeToFfmpeg(c.grade)) ch.f(g)
    if (c.grade.lut) {
      const lut = getMedia(c.grade.lut.mediaId)
      if (lut) {
        const name = `lut${lutN++}.cube`
        copyFileSync(mediaStore.originalPath(lut), resolve(jobDir, name))
        const s = c.grade.lut.strength
        if (s >= 0.999) ch.f(`lut3d=file=${name}:interp=tetrahedral`)
        else ch.raw(`{in}split[${L}_la][${L}_lb];[${L}_lb]lut3d=file=${name}:interp=tetrahedral[${L}_lc];[${L}_la][${L}_lc]blend=all_mode=normal:all_opacity=${n(s, 3)}{out}`)
      }
    }
    if (c.grade.glow > 0) {
      ch.raw(`{in}split[${L}_ga][${L}_gb];[${L}_gb]gblur=sigma=${n(14 * (Math.min(W, H) / 1080), 1)}[${L}_gc];[${L}_ga][${L}_gc]blend=all_mode=screen:all_opacity=${n(c.grade.glow * 0.8, 3)}{out}`)
    }
    if (c.blur > 0) ch.f(`gblur=sigma=${n(c.blur * 40 * (Math.min(W, H) / 1080), 1)}`)

    if (subject) {
      ch.raw(`{in}[${L}_key]alphamerge,format=yuva420p{out}`)
      const r = Math.round(subject.outline * (Math.min(W, H) / 1080))
      // sticker edge: grow the matte (hard edge → blur → re-threshold), paint it, put the person on top
      if (r > 0) {
        ch.raw(`{in}pad=iw+${4 * r}:ih+${4 * r}:${2 * r}:${2 * r}:color=black@0,split=3[${L}_o1][${L}_o2][${L}_o3];`
          + `[${L}_o2]alphaextract,lut=y='if(gt(val,127),255,0)',gblur=sigma=${n(r / 2, 2)},lut=y='clip((val-3)*40,0,255)'[${L}_oa];`
          + `[${L}_o3]drawbox=c=${hexColor(subject.color)}:t=fill:replace=1,format=yuv420p[${L}_oc];`
          + `[${L}_oc][${L}_oa]alphamerge[${L}_edge];[${L}_edge][${L}_o1]overlay=format=auto,format=yuva420p{out}`)
      }
    }

    // ── frame: the same pixels the preview draws, with the picture laid on top ──
    let frameShift = 0
    if (frame) {
      const { geo, rgba } = paintFrame(frame, boxW, boxH)
      writeFileSync(resolve(jobDir, `frame${ci}.rgba`), rgba)
      const fi = addInput(['-stream_loop', '-1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${geo.width}x${geo.height}`, '-framerate', String(F), '-t', n(c.duration, 3), '-i', `frame${ci}.rgba`])
      ch.raw(`[${fi}:v]setpts=PTS-STARTPTS[${L}_fr];[${L}_fr]{in}overlay=x=${geo.left}:y=${geo.top}:format=auto,format=rgba{out}`)
      frameShift = (geo.bottom - geo.top) / 2
      rotate()
    }

    // ── alpha: opacity + transitions ──
    ch.f('format=yuva420p')
    if (tr.opacity < 0.999) ch.f(`colorchannelmixer=aa=${n(tr.opacity, 3)}`)
    const tin = c.transitionIn, tout = c.transitionOut
    if (tin && (tin.type === 'fade' || tin.type === 'zoom')) ch.f(`fade=t=in:st=0:d=${n(tin.duration, 3)}:alpha=1`)
    if (tout && (tout.type === 'fade' || tout.type === 'zoom')) ch.f(`fade=t=out:st=${n(Math.max(0, c.duration - tout.duration), 3)}:d=${n(tout.duration, 3)}:alpha=1`)
    const blendMode = c.type === 'background' && c.blend && c.blend !== 'normal' ? c.blend : null
    // shift onto the timeline (blend layers are padded to full length instead, see below)
    if (!blendMode) ch.f(`setpts=PTS+${n(c.start, 4)}/TB`)

    // ── position ──
    // the frame is uneven (title bar), so shift it to keep the picture itself where the clip is
    const turn = (tr.rotation * Math.PI) / 180
    const px = tr.x * W - Math.sin(turn) * frameShift, py = tr.y * H + Math.cos(turn) * frameShift
    let xe = `(W-w)/2+(${n(px, 2)})`, ye = `(H-h)/2+(${n(py, 2)})`
    const s0 = c.start, s1 = clipEnd(c)
    const slide = (tt: typeof tin, edge: 'in' | 'out') => {
      if (!tt || !tt.type.startsWith('slide')) return ['', '']
      const d = n(tt.duration, 3)
      const p = edge === 'in' ? `(1-clip((t-${n(s0, 3)})/${d},0,1))` : `(clip((t-${n(s1 - tt.duration, 3)})/${d},0,1))`
      const sign = edge === 'in' ? 1 : -1
      switch (tt.type) {
        case 'slide-left': return [`${sign > 0 ? '+' : '-'}W*${p}`, '']
        case 'slide-right': return [`${sign > 0 ? '-' : '+'}W*${p}`, '']
        case 'slide-up': return ['', `${sign > 0 ? '+' : '-'}H*${p}`]
        case 'slide-down': return ['', `${sign > 0 ? '-' : '+'}H*${p}`]
      }
      return ['', '']
    }
    const [ix, iy] = slide(tin, 'in'), [ox, oy] = slide(tout, 'out')
    xe += ix + ox; ye += iy + oy
    const next = `ov${ci}`
    if (blendMode) {
      // alpha-weighted blend: blend(base, layer colour) → keep it only where the layer is opaque → composite over the base
      const padEnd = Math.max(0, D - s1)
      const pad = `tpad=start_duration=${n(s0, 3)}:start_mode=clone:stop_duration=${n(padEnd, 3)}:stop_mode=clone`
      lines.push(`[${ch.cur}]format=yuva420p,split=2[bm${ci}_a][bm${ci}_b]`)
      lines.push(`[bm${ci}_a]format=yuv420p,${pad}[bm${ci}_rgb]`)
      lines.push(`[bm${ci}_b]alphaextract,format=gray,${pad}[bm${ci}_alpha]`)
      lines.push(`[${baseLabel}]split=2[bm${ci}_base1][bm${ci}_base2]`)
      lines.push(`[bm${ci}_base1][bm${ci}_rgb]blend=all_mode=${blendMode}:all_opacity=1,format=yuv420p[bm${ci}_mix]`)
      lines.push(`[bm${ci}_mix][bm${ci}_alpha]alphamerge[bm${ci}_mixa]`)
      lines.push(`[bm${ci}_base2][bm${ci}_mixa]overlay=eof_action=pass:enable='between(t,${n(s0, 3)},${n(s1, 3)})'[${next}]`)
    } else lines.push(`[${baseLabel}][${ch.cur}]overlay=x='${xe}':y='${ye}':eof_action=pass:enable='between(t,${n(s0, 3)},${n(s1, 3)})'[${next}]`)
    baseLabel = next
  }
  const notOnTop = (c: Clip) => !c.onTop || isBehind(project, c)
  /** a later pass shows the same full-length subtitle script, shifted to where the pass starts */
  const subtitles = (file: string) => {
    const draw = `ass=filename=${file}:fontsdir=fonts`
    return T0 > 0 ? `setpts=PTS+${n(T0, 6)}/TB,${draw},setpts=PTS-${n(T0, 6)}/TB` : draw
  }
  layers.under.filter(notOnTop).forEach((c) => drawClip(c))
  layers.behind.forEach((c) => drawClip(c))
  // text behind the person has its own subtitle pass, before they are drawn again
  const behindText = audioOnly ? null : buildAss({ ...project, clips: project.clips.filter((c) => isBehind(project, c)) }, { width: W, height: H, burnCaptions: opts.burnCaptions && captionsBehind(project), textScale: emScale, measure })
  if (behindText) {
    writeFileSync(resolve(jobDir, 'behind.ass'), behindText)
    lines.push(`[${baseLabel}]${subtitles('behind.ass')}[vbehind]`)
    baseLabel = 'vbehind'
  }
  layers.subjects.forEach((s) => drawClip(s.clip, s))
  layers.over.filter(notOnTop).forEach((c) => drawClip(c))

  // ───────── captions + text (libass) ─────────
  // emoji stickers: bundled PNGs, animated with a pop-in, positioned by the same maths as the live preview
  const cap = project.captions
  if (!audioOnly && opts.burnCaptions && cap?.visible) {
    emojiPlacements(cap.cues, cap.style, W, H).slice(0, 80).forEach((e, ei) => {
      const file = resolve(ROOT, 'assets', 'emoji', `${emojiFileName(e.emoji)}.png`)
      if (!existsSync(file) || e.end - e.start < 0.1) return
      if (win && (e.end <= win.from || e.start >= win.to)) return
      const start = e.start - T0, end = e.end - T0
      const dur = e.end - e.start, S = even(e.size)
      const idx = addInput(['-loop', '1', '-framerate', String(F), '-t', n(dur, 3), '-i', file])
      // The pop-in is a zoompan on a transparent canvas: scaling the overlay itself per frame is not possible in FFmpeg because
      // downstream filters keep the first frame's size. zoom 1 shows the whole canvas (emoji at 45 % of S), zoom 2.49 shows it at 112 %.
      const OO = even(S * 1.2), EE = even(S * 1.12), BB = even(OO * (1.12 / 0.45))
      const tt = `(on/${F})`
      const zoom = `(if(lt(${tt},0.16),0.45+0.67*(3*pow(${tt}/0.16,2)-2*pow(${tt}/0.16,3)),if(lt(${tt},0.22),1.12-2*(${tt}-0.16),1))/0.45)`
      lines.push(`[${idx}:v]format=rgba,scale=${EE}:${EE}:flags=bicubic,pad=w=${BB}:h=${BB}:x='(${BB}-${EE})/2':y='(${BB}-${EE})/2':color=black@0,zoompan=z='${zoom}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${OO}x${OO}:fps=${F},format=rgba,fade=t=in:st=0:d=0.08:alpha=1,fade=t=out:st=${n(Math.max(0, dur - 0.15), 3)}:d=0.15:alpha=1,setpts=PTS-STARTPTS+${n(start, 3)}/TB[em${ei}]`)
      lines.push(`[${baseLabel}][em${ei}]overlay=x='${n(e.cx - OO / 2, 1)}':y='${n(e.top + S / 2 - OO / 2, 1)}':eof_action=pass:enable='between(t,${n(start, 3)},${n(end, 3)})'[ove${ei}]`)
      baseLabel = `ove${ei}`
    })
  }

  const ass = audioOnly ? null : buildAss({ ...project, clips: project.clips.filter((c) => !isBehind(project, c)) }, { width: W, height: H, burnCaptions: opts.burnCaptions && !captionsBehind(project), textScale: emScale, measure })
  let vFinal = baseLabel
  if (ass) {
    lines.push(`[${vFinal}]${subtitles('subs.ass')}[vass]`)
    vFinal = 'vass'
  }
  // pictures lifted above the captions and text
  baseLabel = vFinal
  visual.filter((c) => !notOnTop(c)).forEach((c) => drawClip(c))
  vFinal = baseLabel
  if (!audioOnly) lines.push(`[${vFinal}]format=yuv420p[vout]`)

  // ───────── audio ─────────
  const audioClips = flags.videoOnly ? [] : project.clips.filter((c) => {
    if (c.audio.muted) return false
    const tk = project.tracks.find((t) => t.id === c.trackId)
    if (!tk || tk.muted) return false
    if (c.type !== 'video' && c.type !== 'audio') return false
    const m = c.mediaId ? getMedia(c.mediaId) : null
    return !!m && m.hasAudio
  })
  const buses = { voice: [] as string[], duckedMusic: [] as string[], other: [] as string[] }
  audioClips.forEach((c, ai) => {
    const m = getMedia(c.mediaId!)!
    const span = c.duration * c.speed
    let idx = inputCache.get(c.id)
    if (idx === undefined) idx = addInput(['-ss', n(c.in, 4), '-t', n(span, 4), '-i', inputPath(jobDir, m)])
    const lbl = `a${ai}`
    const f: string[] = ['asetpts=PTS-STARTPTS', 'aresample=48000', 'aformat=channel_layouts=stereo:sample_fmts=fltp']
    f.push(...atempoChain(c.speed))
    if (c.audio.denoise) f.push('afftdn=nr=18:nf=-28')
    // RNNoise neural denoiser (the model file is copied beside the filter script so no path needs escaping)
    if ((c.audio.voiceClean ?? 0) > 0.01 && ensureRnnoise(jobDir)) f.push(`arnndn=m=rnnoise.rnnn:mix=${n(c.audio.voiceClean!, 2)}`)
    if (c.audio.enhanceVoice) f.push('highpass=f=85', 'equalizer=f=3200:t=q:w=1.1:g=3', 'acompressor=threshold=0.1:ratio=3:attack=8:release=160:makeup=2')
    if (c.audio.leveler) f.push('dynaudnorm=f=250:g=15:p=0.9:m=8')
    if (Math.abs(c.audio.volume - 1) > 1e-3) f.push(`volume=${n(c.audio.volume, 3)}`)
    if (c.audio.fadeIn > 0) f.push(`afade=t=in:st=0:d=${n(Math.min(c.audio.fadeIn, c.duration), 3)}`)
    if (c.audio.fadeOut > 0) f.push(`afade=t=out:st=${n(Math.max(0, c.duration - c.audio.fadeOut), 3)}:d=${n(Math.min(c.audio.fadeOut, c.duration), 3)}`)
    f.push(`atrim=0:${n(c.duration, 4)}`)
    const ms = Math.round(c.start * 1000)
    if (ms > 0) f.push(`adelay=${ms}|${ms}`)
    f.push(`apad=whole_dur=${n(D, 3)}`)
    lines.push(`[${idx}:a:0]${f.join(',')}[${lbl}]`)
    if (c.audio.role === 'voice' || (c.type === 'video' && c.audio.role === 'other')) buses.voice.push(lbl)
    else if (c.audio.duck && c.audio.role === 'music') buses.duckedMusic.push(lbl)
    else buses.other.push(lbl)
  })

  const mixLabels: string[] = []
  const mix = (labels: string[], out: string) => {
    if (labels.length === 1) { lines.push(`[${labels[0]}]anull[${out}]`); return }
    lines.push(`${labels.map((l) => `[${l}]`).join('')}amix=inputs=${labels.length}:normalize=0:duration=longest[${out}]`)
  }
  if (buses.voice.length) {
    mix(buses.voice, 'voicebus')
    if (buses.duckedMusic.length) {
      lines.push(`[voicebus]asplit=2[voiceA][voiceB]`)
      mix(buses.duckedMusic, 'musicbus')
      lines.push(`[musicbus][voiceB]sidechaincompress=threshold=0.03:ratio=10:attack=15:release=400:makeup=1[ducked]`)
      mixLabels.push('voiceA', 'ducked')
    } else mixLabels.push('voicebus')
  } else if (buses.duckedMusic.length) {
    mix(buses.duckedMusic, 'musicbus'); mixLabels.push('musicbus')
  }
  if (buses.other.length) { mix(buses.other, 'otherbus'); mixLabels.push('otherbus') }

  // optional final loudness normalisation (EBU R128 single pass) — resampled back to 48 kHz because loudnorm upsamples internally
  const lm = flags.loudnormMeasured
  const master = opts.loudness == null ? ''
    : lm ? `loudnorm=I=${n(opts.loudness, 1)}:TP=-1.5:LRA=11:measured_I=${n(lm.i, 2)}:measured_TP=${n(lm.tp, 2)}:measured_LRA=${n(lm.lra, 2)}:measured_thresh=${n(lm.thresh, 2)}:offset=${n(lm.offset, 2)}:linear=true,aresample=48000,`
    : `loudnorm=I=${n(opts.loudness, 1)}:TP=-1.5:LRA=11,aresample=48000,`
  if (flags.videoOnly) { /* the mix is rendered in its own pass */ }
  else if (mixLabels.length) {
    if (mixLabels.length === 1) lines.push(`[${mixLabels[0]}]${master}alimiter=limit=0.97,atrim=0:${n(D, 3)}[aout]`)
    else lines.push(`${mixLabels.map((l) => `[${l}]`).join('')}amix=inputs=${mixLabels.length}:normalize=0:duration=longest,${master}alimiter=limit=0.97,atrim=0:${n(D, 3)}[aout]`)
  } else {
    const si = addInput(['-f', 'lavfi', '-t', n(D, 3), '-i', 'anullsrc=r=48000:cl=stereo'])
    lines.push(`[${si}:a]anull[aout]`)
  }

  // ───────── encode args ─────────
  const args: string[] = ['-y', '-filter_complex_threads', String(threads())]
  for (const inp of inputs) args.push(...inp)
  args.push('-filter_complex_script', 'filters.txt')
  if (audioOnly) args.push('-map', '[aout]', '-vn', '-t', n(D, 3), ...(flags.audioArgs ?? ['-c:a', 'libmp3lame', '-b:a', '160k']))
  else {
    args.push('-map', '[vout]', ...(flags.videoOnly ? ['-an'] : ['-map', '[aout]']), '-r', String(F))
    // a pass must hold an exact number of frames, or the joined video drifts against the audio
    args.push(...(win ? ['-frames:v', String(Math.round(D * F))] : ['-t', n(D, 3)]))
    args.push(...videoArgs(opts, flags.hardware), ...(flags.videoOnly ? [] : audioArgs(opts)), ...containerArgs(opts))
  }
  const graph = lines.join(';\n')
  return { args, duration: D, filterGraph: graph, assText: ass }
}

export function videoArgs(o: ExportOptions, hardware?: HardwareKind | null): string[] {
  const rate = o.videoBitrate > 0 ? ['-b:v', `${o.videoBitrate}k`, '-maxrate', `${Math.round(o.videoBitrate * 1.5)}k`, '-bufsize', `${o.videoBitrate * 2}k`] : []
  const color = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
  const tag = o.codec === 'h265' ? ['-tag:v', 'hvc1'] : []
  if (hardware && o.codec !== 'vp9') return [...hardwareVideoArgs(hardware, o), ...tag, ...color]
  const x264 = o.speed === 'quality' ? 'slow' : o.speed === 'fast' ? 'veryfast' : 'medium'
  const cpu = String(threads())
  switch (o.codec) {
    case 'h265':
      return ['-c:v', 'libx265', '-preset', x264, ...(o.videoBitrate > 0 ? rate : ['-crf', String(o.crf)]), ...tag, '-x265-params', `log-level=error:pools=${cpu}`, ...color]
    case 'vp9':
      return ['-c:v', 'libvpx-vp9', '-threads', cpu, '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', ...(o.videoBitrate > 0 ? ['-b:v', `${o.videoBitrate}k`] : ['-crf', String(o.crf), '-b:v', '0']), ...color]
    default:
      return ['-c:v', 'libx264', '-threads', cpu, '-preset', x264, '-profile:v', 'high', ...(o.videoBitrate > 0 ? rate : ['-crf', String(o.crf)]), ...color]
  }
}
export const audioArgs = (o: ExportOptions): string[] => ['-c:a', o.codec === 'vp9' ? 'libopus' : 'aac', '-b:a', `${o.audioBitrate}k`]
export const containerArgs = (o: ExportOptions): string[] => (o.codec === 'vp9' ? [] : ['-movflags', '+faststart'])

export { reframeAt }
