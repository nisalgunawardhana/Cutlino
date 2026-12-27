// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Cutlino — project schema.
 *
 * The project is a plain JSON document: it stores *editing instructions* and
 * references to media by id. Media bytes never live inside the project.
 * All times are in seconds (floats). Track order: index 0 is the bottom-most layer.
 */
import { z } from 'zod'
import { FRAME_STYLES } from './frame'

// ───────────────────────── colour grading ─────────────────────────
export const PointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
export type Point = z.infer<typeof PointSchema>

const rgb = z.object({ r: z.number().min(-1).max(1), g: z.number().min(-1).max(1), b: z.number().min(-1).max(1) })

export const ColorGradeSchema = z.object({
  exposure: z.number().min(-3).max(3), // stops
  brightness: z.number().min(-1).max(1),
  contrast: z.number().min(-1).max(1),
  saturation: z.number().min(-1).max(1),
  vibrance: z.number().min(-1).max(1),
  temperature: z.number().min(-1).max(1), // −cool … +warm
  tint: z.number().min(-1).max(1), // −green … +magenta
  highlights: z.number().min(-1).max(1),
  shadows: z.number().min(-1).max(1),
  whites: z.number().min(-1).max(1),
  blacks: z.number().min(-1).max(1),
  gamma: z.number().min(0.4).max(2.5),
  fade: z.number().min(0).max(1),
  hue: z.number().min(-180).max(180),
  sharpness: z.number().min(0).max(1),
  clarity: z.number().min(0).max(1),
  vignette: z.number().min(0).max(1),
  glow: z.number().min(0).max(1),
  /** Temporal + spatial noise reduction (FFmpeg hqdn3d) at export, 0‥1. Absent = off. Not shown in the live preview. */
  denoise: z.number().min(0).max(1).optional(),
  /** Per-colour correction: hue shift, saturation and lightness for each colour band, each −1‥1. */
  hsl: z.partialRecord(z.enum(['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta']), z.object({ h: z.number().min(-1).max(1), s: z.number().min(-1).max(1), l: z.number().min(-1).max(1) })).optional(),
  /** Lift / gamma / gain colour wheels, expressed as per-channel offsets. */
  wheels: z.object({ lift: rgb, gamma: rgb, gain: rgb }),
  /** User RGB curves. Empty array = identity. Endpoints are implicit. */
  curves: z.object({
    master: z.array(PointSchema),
    r: z.array(PointSchema),
    g: z.array(PointSchema),
    b: z.array(PointSchema),
  }),
  /** Imported .cube LUT (media id) + strength 0‥1. Applied by FFmpeg at export. */
  lut: z.object({ mediaId: z.string(), strength: z.number().min(0).max(1) }).nullable(),
  /** Preset id the grade started from (informational). */
  preset: z.string().nullable(),
})
export type ColorGrade = z.infer<typeof ColorGradeSchema>

const zeroRgb = () => ({ r: 0, g: 0, b: 0 })
export const defaultGrade = (): ColorGrade => ({
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0,
  highlights: 0, shadows: 0, whites: 0, blacks: 0, gamma: 1, fade: 0, hue: 0,
  sharpness: 0, clarity: 0, vignette: 0, glow: 0,
  wheels: { lift: zeroRgb(), gamma: zeroRgb(), gain: zeroRgb() },
  curves: { master: [], r: [], g: [], b: [] },
  lut: null, preset: null,
})

// ───────────────────────── transform / text / transitions ─────────────────────────
export const TransformSchema = z.object({
  x: z.number(), // fraction of frame width, 0 = centred
  y: z.number(),
  scale: z.number().min(0.05).max(10),
  rotation: z.number().min(-360).max(360), // degrees
  flipH: z.boolean(),
  flipV: z.boolean(),
  opacity: z.number().min(0).max(1),
  crop: z.object({ l: z.number().min(0).max(0.95), t: z.number().min(0).max(0.95), r: z.number().min(0).max(0.95), b: z.number().min(0).max(0.95) }),
  fit: z.enum(['contain', 'cover', 'fill']),
})
export type Transform = z.infer<typeof TransformSchema>
export const defaultTransform = (): Transform => ({
  x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, opacity: 1,
  crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'contain',
})

export const TransitionSchema = z.object({
  type: z.enum(['fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom', 'dissolve']),
  duration: z.number().min(0.1).max(3),
})
export type Transition = z.infer<typeof TransitionSchema>

export const TextStyleSchema = z.object({
  font: z.string(),
  size: z.number().min(8).max(600), // px at 1080 reference height
  weight: z.number().min(100).max(900),
  color: z.string(),
  outlineColor: z.string(),
  outlineWidth: z.number().min(0).max(30),
  shadow: z.number().min(0).max(30),
  shadowColor: z.string(),
  box: z.boolean(),
  boxColor: z.string(),
  boxOpacity: z.number().min(0).max(1),
  align: z.enum(['left', 'center', 'right']),
  lineSpacing: z.number().min(0.6).max(2.5),
  uppercase: z.boolean(),
  /** Soft outer glow radius in px at 1080 reference height (0 / absent = none). */
  glow: z.number().min(0).max(80).optional(),
  glowColor: z.string().optional(),
})
export type TextStyle = z.infer<typeof TextStyleSchema>
export const defaultTextStyle = (): TextStyle => ({
  font: 'Inter', size: 72, weight: 700, color: '#ffffff', outlineColor: '#000000', outlineWidth: 4,
  shadow: 2, shadowColor: '#000000', box: false, boxColor: '#000000', boxOpacity: 0.6,
  align: 'center', lineSpacing: 1.1, uppercase: false,
})

export const TextAnimationSchema = z.enum(['none', 'fade', 'pop', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom-out', 'blur-in', 'typewriter'])
export type TextAnimation = z.infer<typeof TextAnimationSchema>

export const TextPropsSchema = z.object({
  content: z.string(),
  style: TextStyleSchema,
  animation: TextAnimationSchema,
})
export type TextProps = z.infer<typeof TextPropsSchema>

export const BackgroundSpecSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('solid'), color: z.string() }),
  z.object({
    kind: z.literal('gradient'), from: z.string(), to: z.string(), angle: z.number(),
    /** Optional layer extras. Alpha 0‥1 per end colour (default 1), `stop` = where the end colour is reached (0.02‥1 of the gradient length). */
    fromAlpha: z.number().min(0).max(1).optional(), toAlpha: z.number().min(0).max(1).optional(), stop: z.number().min(0.02).max(1).optional(),
    shape: z.enum(['linear', 'radial']).optional(),
    /** Radial centre (0‥1 of the frame) and radius (fraction of the longer frame side). */
    cx: z.number().min(0).max(1).optional(), cy: z.number().min(0).max(1).optional(), radius: z.number().min(0.05).max(2).optional(),
  }),
])
export type BackgroundSpec = z.infer<typeof BackgroundSpecSchema>

// ───────────────────────── reframe / cutout ─────────────────────────
// t may be negative: after a split/trim the keyframes stay in the clip's own time base and interpolation clamps at the ends
export const ReframeKeyframeSchema = z.object({ t: z.number(), cx: z.number().min(0).max(1), cy: z.number().min(0).max(1) })
export type ReframeKeyframe = z.infer<typeof ReframeKeyframeSchema>

export const ReframeSchema = z.object({
  /** Normalised subject centre over *clip-local source time* (seconds into the clip, pre-speed). */
  keyframes: z.array(ReframeKeyframeSchema).min(1),
  /** Zoom multiplier applied on top of "cover" fit. 1 = just fill the frame. */
  zoom: z.number().min(1).max(4),
})
export type Reframe = z.infer<typeof ReframeSchema>

export const CutoutSchema = z.object({
  /** WebM (VP9 + alpha) used for real-time preview. */
  previewMediaId: z.string(),
  /** 8-bit grayscale matte video used by FFmpeg at export (alphamerge). */
  matteMediaId: z.string(),
  /** Source-time range (seconds) the matte covers. */
  from: z.number(),
  to: z.number(),
  model: z.string(),
})
export type Cutout = z.infer<typeof CutoutSchema>

// ───────────────────────── audio ─────────────────────────
export const AudioPropsSchema = z.object({
  volume: z.number().min(0).max(4),
  muted: z.boolean(),
  fadeIn: z.number().min(0).max(30),
  fadeOut: z.number().min(0).max(30),
  denoise: z.boolean(),
  enhanceVoice: z.boolean(),
  /** Mark as music/bed: gets ducked under any "voice" clip when track duck is on. */
  role: z.enum(['voice', 'music', 'sfx', 'other']),
  duck: z.boolean(),
  /** RNNoise neural voice clean-up (FFmpeg arnndn), 0‥1 = how much of the cleaned signal is mixed in. Absent / 0 = off. */
  voiceClean: z.number().min(0).max(1).optional(),
  /** Evens out loud and quiet phrases (dynamic normaliser) so speech sits at a steady level. */
  leveler: z.boolean().optional(),
  /** More one-tick clean-up, all applied to the rendered sound. Absent = off. */
  deHum: z.boolean().optional(),
  lowCut: z.boolean().optional(),
  gate: z.boolean().optional(),
  deClick: z.boolean().optional(),
  deEss: z.boolean().optional(),
  /** Three-band tone control in dB (applied on export). */
  eq: z.object({ low: z.number().min(-12).max(12), mid: z.number().min(-12).max(12), high: z.number().min(-12).max(12) }).optional(),
})
export type AudioProps = z.infer<typeof AudioPropsSchema>
export const defaultAudio = (): AudioProps => ({
  volume: 1, muted: false, fadeIn: 0, fadeOut: 0, denoise: false, enhanceVoice: false, role: 'other', duck: false,
})

// ───────────────────────── clips & tracks ─────────────────────────
/** Blend modes for colour/gradient layers (preview: CSS mix-blend-mode; export: FFmpeg blend). */
export const BlendModeSchema = z.enum(['normal', 'multiply', 'screen', 'overlay', 'softlight', 'hardlight', 'lighten', 'darken', 'addition', 'exclusion'])
export type BlendMode = z.infer<typeof BlendModeSchema>

export const ClipTypeSchema = z.enum(['video', 'audio', 'image', 'text', 'background', 'adjustment'])
export type ClipType = z.infer<typeof ClipTypeSchema>

export type HslBand = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta'
/** `t` is clip-local timeline seconds; `ease` smooths the way to the next key. */
export const KeyframeSchema = z.object({ t: z.number(), v: z.number(), ease: z.boolean().optional() })
export type Keyframe = z.infer<typeof KeyframeSchema>
export const KEY_PROPS = ['x', 'y', 'scale', 'opacity', 'volume'] as const
export type KeyProp = (typeof KEY_PROPS)[number]
const keyList = z.array(KeyframeSchema).max(60)
export const ClipKeysSchema = z.object({ x: keyList, y: keyList, scale: keyList, opacity: keyList, volume: keyList }).partial()
export type ClipKeys = z.infer<typeof ClipKeysSchema>
export const ChromaSchema = z.object({ color: z.enum(['green', 'blue', 'red']), similarity: z.number().min(0).max(0.8), softness: z.number().min(0.01).max(0.6), spill: z.boolean() })
export type Chroma = z.infer<typeof ChromaSchema>
/** Centre and size are fractions of the picture. */
export const MaskSchema = z.object({ shape: z.enum(['rect', 'ellipse']), x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.02).max(2), h: z.number().min(0.02).max(2), feather: z.number().min(0).max(0.5), invert: z.boolean() })
export type Mask = z.infer<typeof MaskSchema>
/** Limits an adjustment layer to one area of the frame; `path` moves that area over time. */
export const RegionSchema = z.object({
  shape: z.enum(['rect', 'ellipse']), w: z.number().min(0.02).max(1), h: z.number().min(0.02).max(1), feather: z.number().min(0).max(0.5), pixelate: z.number().min(0).max(1),
  path: z.array(z.object({ t: z.number(), cx: z.number().min(-0.5).max(1.5), cy: z.number().min(-0.5).max(1.5) })).min(1).max(80),
})
export type Region = z.infer<typeof RegionSchema>
/** What to show behind the person once they are cut out: the original picture (blurred / recoloured), a colour or another file. */
export const LightSchema = z.object({
  kind: z.enum(['strip', 'ring', 'frame', 'hexagons', 'glow', 'beam', 'bokeh']),
  color: z.string(),
  intensity: z.number().min(0).max(1.5),
  /** centre (the lamp itself for a beam), 0‥1 of the picture on screen */
  x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  size: z.number().min(0.05).max(1.5), thickness: z.number().min(0).max(1), angle: z.number().min(-180).max(180),
})
export type Light = z.infer<typeof LightSchema>
export type LightKind = Light['kind']
export const MAX_LIGHTS = 8
export const BackdropSchema = z.object({ lights: z.array(LightSchema).max(8).optional(), blur: z.number().min(0).max(1), brightness: z.number().min(-1).max(1), saturation: z.number().min(-1).max(1), color: z.string().nullable(), mediaId: z.string().nullable() })
export type Backdrop = z.infer<typeof BackdropSchema>
export const defaultBackdrop = (): Backdrop => ({ blur: 0.4, brightness: 0, saturation: 0, color: null, mediaId: null })

/** Remembers what a screen layout changed, so it can be re-applied or undone. `owner` is the item the layout belongs to. */
export const ClipLayoutSchema = z.object({ owner: z.string(), kind: z.string(), fill: z.boolean(), prev: TransformSchema, reframe: ReframeSchema.nullable() })
export type ClipLayout = z.infer<typeof ClipLayoutSchema>
export const ClipSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  type: ClipTypeSchema,
  name: z.string(),
  mediaId: z.string().nullable(),
  start: z.number().min(0), // timeline position
  duration: z.number().min(0.039), // timeline length (post-speed); 0.04 s floor with room for float rounding
  in: z.number().min(0), // source offset (seconds)
  speed: z.number().min(0.25).max(4),
  transform: TransformSchema,
  grade: ColorGradeSchema,
  audio: AudioPropsSchema,
  transitionIn: TransitionSchema.nullable(),
  transitionOut: TransitionSchema.nullable(),
  text: TextPropsSchema.nullable(),
  background: BackgroundSpecSchema.nullable(),
  /** How a colour/gradient layer combines with what is beneath it (absent = normal). */
  blend: BlendModeSchema.optional(),
  /** Blur strength 0‥1 (used for "blurred background" clips: a blurred copy of the media). */
  blur: z.number().min(0).max(1),
  reframe: ReframeSchema.nullable(),
  cutout: CutoutSchema.nullable(),
  frame: z.enum(FRAME_STYLES).nullish(),
  layout: ClipLayoutSchema.nullish(),
  /** drawn over captions and text, which otherwise sit above every picture */
  onTop: z.boolean().optional(),
  /** drawn behind the person in the main video; outline = sticker edge around them, px at 1080p */
  behind: z.object({ outline: z.number().min(0).max(40), color: z.string() }).nullish(),
  /** cut-out of the person, used only to redraw them over `behind` items (the clip keeps its background) */
  subject: CutoutSchema.nullish(),
  /** Clips sharing a group id move together (e.g. video + detached/linked audio). */
  group: z.string().nullable(),
  keys: ClipKeysSchema.optional(),
  chroma: ChromaSchema.nullish(),
  mask: MaskSchema.nullish(),
  backdrop: BackdropSchema.nullish(),
  region: RegionSchema.nullish(),
  /** set while the clip plays a reversed copy of its footage; remembers the original */
  reversed: z.object({ mediaId: z.string(), in: z.number() }).nullish(),
})
export type Clip = z.infer<typeof ClipSchema>

export const TrackSchema = z.object({
  id: z.string(),
  kind: z.enum(['video', 'audio']),
  name: z.string(),
  muted: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  /** level of everything on this track (1 = unchanged) */
  volume: z.number().min(0).max(2).optional(),
})
export type Track = z.infer<typeof TrackSchema>

// ───────────────────────── captions ─────────────────────────
export const WordSchema = z.object({
  text: z.string(), start: z.number(), end: z.number(),
  /** Marked as a keyword: drawn in the style's keyword colour (and optionally larger). */
  key: z.boolean().optional(),
})
export type Word = z.infer<typeof WordSchema>

export const CueSchema = z.object({
  id: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string(),
  words: z.array(WordSchema).optional(),
  /** One emoji shown as a sticker above the caption while this cue is on screen. */
  emoji: z.string().max(16).optional(),
})
export type Cue = z.infer<typeof CueSchema>

export const CaptionAnimationSchema = z.enum(['none', 'fade', 'pop', 'word-highlight', 'karaoke', 'word-by-word'])
export type CaptionAnimation = z.infer<typeof CaptionAnimationSchema>

export const CaptionStyleSchema = z.object({
  preset: z.string(),
  font: z.string(),
  size: z.number().min(10).max(300),
  weight: z.number().min(100).max(900),
  color: z.string(),
  highlightColor: z.string(),
  outlineColor: z.string(),
  outlineWidth: z.number().min(0).max(30),
  shadow: z.number().min(0).max(30),
  box: z.boolean(),
  boxColor: z.string(),
  boxOpacity: z.number().min(0).max(1),
  /** Vertical position as fraction of frame height (0 top … 1 bottom) for the *bottom* of the caption block. */
  positionY: z.number().min(0).max(1),
  lineSpacing: z.number().min(0.6).max(2.5),
  maxWordsPerLine: z.number().min(1).max(20),
  maxLines: z.number().min(1).max(4),
  animation: CaptionAnimationSchema,
  uppercase: z.boolean(),
  // ── optional fine-tuning (absent = the classic look) ──
  /** Extra spacing between letters, px at 1080 reference. */
  letterSpacing: z.number().min(-5).max(30).optional(),
  shadowColor: z.string().optional(),
  /** Padding between text and the background box edge, px at 1080 reference. */
  boxPadding: z.number().min(0).max(60).optional(),
  /** Size multiplier of the word currently spoken (word-highlight animation). */
  highlightScale: z.number().min(1).max(1.5).optional(),
  /** Horizontal offset of the caption block, −0.4‥0.4 of the frame width. */
  positionX: z.number().min(-0.45).max(0.45).optional(),
  /** Soft outer glow radius (px at 1080) and colour. */
  glow: z.number().min(0).max(80).optional(), glowColor: z.string().optional(),
  /** Colour / size multiplier of words marked as keywords (Word.key). */
  keywordColor: z.string().optional(), keywordScale: z.number().min(1).max(1.6).optional(),
  /** Corner radius of the background box, px at 1080 reference (absent = 0.2 × font size). Rounded in preview AND export. */
  boxRadius: z.number().min(0).max(120).optional(),
  /** Emoji stickers (Cue.emoji): shown unless false; size = multiple of the caption font size. */
  showEmoji: z.boolean().optional(), emojiScale: z.number().min(0.6).max(4).optional(),
  /** “Behind me”: captions are drawn behind the person in the main video (outline = sticker edge around them, px at 1080p). */
  behind: z.object({ outline: z.number().min(0).max(40), color: z.string() }).optional(),
})
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>

export const CaptionTrackSchema = z.object({
  language: z.string(), // BCP-47-ish: "en", "si", "mixed"
  provider: z.string().nullable(),
  cues: z.array(CueSchema),
  style: CaptionStyleSchema,
  visible: z.boolean(),
  /** How precise the word timings are: 'word' = measured by the engine, 'phrase' = spread evenly inside each phrase (estimate). */
  wordTiming: z.enum(['word', 'phrase']).optional(),
})
export type CaptionTrack = z.infer<typeof CaptionTrackSchema>

// ───────────────────────── project ─────────────────────────
export const ProjectSettingsSchema = z.object({
  width: z.number().int().min(64).max(7680),
  height: z.number().int().min(64).max(4320),
  fps: z.number().min(1).max(120),
  background: z.string(),
  platform: z.string().nullable(),
})
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>

export const ProjectSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  settings: ProjectSettingsSchema,
  /** Media (library assets) used by this project. Actual bytes live in server storage. */
  mediaIds: z.array(z.string()),
  tracks: z.array(TrackSchema),
  clips: z.array(ClipSchema),
  captions: CaptionTrackSchema.nullable(),
  /** more caption tracks (e.g. a second language), drawn as well; `captions` is the one being edited */
  extraCaptions: z.array(CaptionTrackSchema).max(5).optional(),
  markers: z.array(z.object({ id: z.string(), t: z.number().min(0), label: z.string().max(80) })).max(200).optional(),
  /** the stretch marked with I and O */
  inOut: z.object({ in: z.number().min(0), out: z.number().min(0) }).nullish(),
})
export type Project = z.infer<typeof ProjectSchema>

// ───────────────────────── media (server-side library entries) ─────────────────────────
export interface MediaAsset {
  id: string
  name: string
  kind: 'video' | 'audio' | 'image' | 'lut' | 'matte'
  mime: string
  size: number
  duration: number // seconds (0 for images)
  width: number
  height: number
  fps: number
  hasAudio: boolean
  hasVideo: boolean
  rotation: number
  createdAt: string
  folder: string
  /** derived URLs, filled by server */
  url: string
  thumbUrl: string | null
  proxyUrl: string | null
  waveformUrl: string | null
  /** If this asset was derived from another (cutout/matte), the parent's id. */
  parentId?: string
  meta?: Record<string, unknown>
}

export interface ExportRecord {
  id: string
  projectId: string
  projectName: string
  createdAt: string
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  progress: number
  preset: ExportOptions
  error?: string
  url?: string
  size?: number
  durationMs?: number
  /** which encoder made the file: 'software' or the hardware one */
  encoder?: string
  /** 1-based place in the render queue while waiting (set by the API). */
  queuePosition?: number
}

export const ExportOptionsSchema = z.object({
  preset: z.string(),
  width: z.number().int().min(64).max(7680),
  height: z.number().int().min(64).max(4320),
  fps: z.number().min(1).max(120),
  codec: z.enum(['h264', 'h265', 'vp9', 'prores']),
  container: z.enum(['mp4', 'webm', 'mov']),
  /** Video bitrate in kbps, 0 = use CRF quality mode. */
  videoBitrate: z.number().min(0).max(200000),
  crf: z.number().min(0).max(51),
  audioBitrate: z.number().min(64).max(512),
  burnCaptions: z.boolean(),
  range: z.object({ start: z.number().min(0), end: z.number().min(0) }).nullable(),
  /** Encoder effort: slower = smaller / cleaner file at the same CRF. Default "balanced" (x264 medium). */
  speed: z.enum(['fast', 'balanced', 'quality']).optional(),
  /** Use the graphics-hardware encoder when this computer has a working one (not used for "quality"). */
  hardware: z.boolean().optional(),
  /** Normalise the final mix to this integrated loudness (LUFS, e.g. −14 for social). Absent / null = untouched. */
  loudness: z.number().min(-30).max(-8).nullable().optional(),
  /** Human label for the export queue (e.g. “TikTok 1080×1920”). */
  label: z.string().max(80).optional(),
})
export type ExportOptions = z.infer<typeof ExportOptionsSchema>

// ───────────────────────── factories ─────────────────────────
export const uid = (prefix = 'id'): string =>
  `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`

export function emptyProject(name: string, settings?: Partial<ProjectSettings>): Project {
  const now = new Date().toISOString()
  return {
    version: 1,
    id: uid('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    settings: { width: 1920, height: 1080, fps: 30, background: '#000000', platform: null, ...settings },
    mediaIds: [],
    tracks: [
      { id: 'a2', kind: 'audio', name: 'Music', muted: false, hidden: false, locked: false },
      { id: 'a1', kind: 'audio', name: 'Voice', muted: false, hidden: false, locked: false },
      { id: 'v1', kind: 'video', name: 'Video 1', muted: false, hidden: false, locked: false },
      { id: 'v2', kind: 'video', name: 'Video 2', muted: false, hidden: false, locked: false },
      { id: 'v3', kind: 'video', name: 'Overlay', muted: false, hidden: false, locked: false },
    ],
    clips: [],
    captions: null,
  }
}

export function newClip(partial: Partial<Clip> & Pick<Clip, 'trackId' | 'type' | 'name' | 'duration'>): Clip {
  return {
    id: uid('clp'),
    mediaId: null,
    start: 0,
    in: 0,
    speed: 1,
    transform: defaultTransform(),
    grade: defaultGrade(),
    audio: defaultAudio(),
    transitionIn: null,
    transitionOut: null,
    text: null,
    background: null,
    blur: 0,
    reframe: null,
    cutout: null,
    group: null,
    ...partial,
  }
}
