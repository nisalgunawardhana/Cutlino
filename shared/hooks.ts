// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { TitleStyleId } from './viral'
/**
 * Short-form video "hooks" and one-click style packs.
 *
 * A hook is whatever happens in the first ~3 seconds to stop the scroll. Cutlino builds hooks from
 * three real, editable ingredients (never a black box):
 *   1. a text promise on screen (animated title from a template below),
 *   2. a pattern interrupt (punch-in zoom on the opening seconds and/or a white flash),
 *   3. optionally a cold-open teaser: the best moment copied to the very start (see `add_teaser`).
 * Every ingredient is an ordinary clip on the timeline afterwards.
 */
import type { TextStyle } from './types'

export interface HookTemplate {
  id: string
  label: string
  description: string
  style: Partial<TextStyle>
  animation: 'none' | 'fade' | 'pop' | 'slide-up' | 'typewriter'
  /** Vertical position: −0.5 top … 0.5 bottom (add_text convention). */
  y: number
  duration: number
  /** Scale applied to the opening seconds (1 = no punch-in). */
  punchIn: number
  flash: boolean
  sinhala?: boolean
  /** Default sound effect id played with the title ('none' = silent). */
  sfx: string
  /** Which part of the style the colour picker changes. */
  colorTarget?: 'fill' | 'glow' | 'box'
}

export const HOOK_TEMPLATES: HookTemplate[] = [
  { id: 'glow-title', label: 'Glow Title', description: 'Tall white title with a soft neon-pink glow — giveaways, drops, announcements.',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#ffffff', outlineWidth: 0, shadow: 0, uppercase: true, glow: 46, glowColor: '#ff3d8b' }, animation: 'pop', y: -0.3, duration: 3, punchIn: 1.05, flash: false, sfx: 'impact', colorTarget: 'glow' },
  { id: 'glow-cyan', label: 'Glow Cyan', description: 'Same style with an electric-blue glow.',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#ffffff', outlineWidth: 0, shadow: 0, uppercase: true, glow: 46, glowColor: '#22d3ff' }, animation: 'pop', y: -0.3, duration: 3, punchIn: 1.05, flash: false, sfx: 'impact', colorTarget: 'glow' },
  { id: 'outline-blue', label: 'Outline Blue', description: 'Huge coloured word with a thick white outline (LinkedIn-style keyword).',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#3b94f7', outlineColor: '#ffffff', outlineWidth: 30, shadow: 0, uppercase: true }, animation: 'pop', y: -0.28, duration: 2.6, punchIn: 1.04, flash: false, sfx: 'pop', colorTarget: 'fill' },
  { id: 'outline-green', label: 'Outline Green', description: 'Fresh green word, thick white outline.',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#4fb533', outlineColor: '#ffffff', outlineWidth: 30, shadow: 0, uppercase: true }, animation: 'pop', y: -0.28, duration: 2.6, punchIn: 1.04, flash: false, sfx: 'pop', colorTarget: 'fill' },
  { id: 'outline-red', label: 'Outline Red', description: 'Hot red word, thick white outline.',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#ff3b3b', outlineColor: '#ffffff', outlineWidth: 30, shadow: 0, uppercase: true }, animation: 'pop', y: -0.28, duration: 2.6, punchIn: 1.04, flash: false, sfx: 'pop', colorTarget: 'fill' },
  { id: 'outline-yellow', label: 'Outline Yellow', description: 'Bright yellow word with a heavy black outline.',
    style: { font: 'Bebas Neue', size: 420, weight: 400, color: '#ffd400', outlineColor: '#111111', outlineWidth: 30, shadow: 0, uppercase: true }, animation: 'pop', y: -0.28, duration: 2.6, punchIn: 1.04, flash: false, sfx: 'pop', colorTarget: 'fill' },
  { id: 'big-question', label: 'Big Question', description: 'Huge yellow all-caps question that pops in.',
    style: { font: 'Anton', size: 130, weight: 400, color: '#ffe600', outlineWidth: 9, shadow: 4, uppercase: true }, animation: 'pop', y: -0.2, duration: 2.8, punchIn: 1.08, flash: false, sfx: 'pop' },
  { id: 'stop-scrolling', label: 'Stop Scrolling', description: 'Red alert bar + flash — an unmissable pattern interrupt.',
    style: { font: 'Anton', size: 104, weight: 400, color: '#ffffff', outlineWidth: 0, shadow: 0, uppercase: true, box: true, boxColor: '#e10600', boxOpacity: 0.96 }, animation: 'pop', y: -0.22, duration: 2.4, punchIn: 1.1, flash: true, sfx: 'impact', colorTarget: 'box' },
  { id: 'highlight-box', label: 'Highlighter', description: 'Black text on a yellow marker box.',
    style: { font: 'Archivo Black', size: 92, weight: 400, color: '#111111', outlineWidth: 0, shadow: 0, uppercase: true, box: true, boxColor: '#ffe600', boxOpacity: 1 }, animation: 'pop', y: -0.18, duration: 2.8, punchIn: 1.06, flash: false, sfx: 'pop', colorTarget: 'box' },
  { id: 'clean-bold', label: 'Clean Bold', description: 'Modern white headline that slides up.',
    style: { font: 'Montserrat', size: 100, weight: 900, color: '#ffffff', outlineWidth: 6, shadow: 3, uppercase: true }, animation: 'slide-up', y: -0.2, duration: 3, punchIn: 1.05, flash: false, sfx: 'whoosh' },
  { id: 'typewriter', label: 'Typewriter Secret', description: 'Letter-by-letter reveal for curiosity hooks.',
    style: { font: 'Poppins', size: 86, weight: 700, color: '#ffffff', outlineWidth: 5, shadow: 2, uppercase: false, box: true, boxColor: '#000000', boxOpacity: 0.55 }, animation: 'typewriter', y: -0.18, duration: 3.2, punchIn: 1.04, flash: false, sfx: 'none' },
  { id: 'pov-card', label: 'POV Card', description: 'Small translucent card — great for relatable / story hooks.',
    style: { font: 'Poppins', size: 72, weight: 700, color: '#ffffff', outlineWidth: 0, shadow: 0, uppercase: false, box: true, boxColor: '#000000', boxOpacity: 0.62 }, animation: 'fade', y: -0.3, duration: 3, punchIn: 1, flash: false, sfx: 'pop' },
  { id: 'neon-hook', label: 'Neon Hook', description: 'Cyan-glow type for tech, gaming and night content.',
    style: { font: 'Bebas Neue', size: 150, weight: 400, color: '#eaffff', outlineColor: '#00e5ff', outlineWidth: 4, shadow: 0, uppercase: true, glow: 30, glowColor: '#00e5ff' }, animation: 'pop', y: -0.2, duration: 2.6, punchIn: 1.08, flash: true, sfx: 'impact', colorTarget: 'glow' },
  { id: 'comic-shout', label: 'Comic Shout', description: 'Loud comic lettering for fun, high-energy videos.',
    style: { font: 'Luckiest Guy', size: 120, weight: 400, color: '#ffffff', outlineColor: '#000000', outlineWidth: 10, shadow: 5, uppercase: true }, animation: 'pop', y: -0.18, duration: 2.6, punchIn: 1.1, flash: false, sfx: 'pop' },
  { id: 'sinhala-bold', label: 'සිංහල Bold Hook', description: 'Bold Sinhala title with outline (Noto Sans Sinhala).', sinhala: true,
    style: { font: 'Noto Sans Sinhala', size: 120, weight: 800, color: '#ffe600', outlineWidth: 8, shadow: 4, uppercase: false }, animation: 'pop', y: -0.2, duration: 3, punchIn: 1.08, flash: false, sfx: 'pop' },
  { id: 'sinhala-sigiri', label: 'සිංහල Sigiri Hook', description: 'Sinhala hook set in AF Sigiri.', sinhala: true,
    style: { font: 'AF Sigiri', size: 130, weight: 400, color: '#ffffff', outlineWidth: 8, shadow: 4, uppercase: false }, animation: 'fade', y: -0.2, duration: 3, punchIn: 1.06, flash: false, sfx: 'pop' },
]
export const hookTemplateById = (id: string) => HOOK_TEMPLATES.find((h) => h.id === id)

export interface HookLineGroup { id: string; label: string; lines: string[]; sinhala?: boolean }
/** Proven opening-line patterns. They are starting points — edit them to match the video. */
export const HOOK_LINES: HookLineGroup[] = [
  { id: 'curiosity', label: 'Curiosity', lines: ['Nobody tells you this…', 'Wait for the end', 'This changes everything', 'I wish I knew this sooner', 'The secret they don’t share', 'You’re doing it wrong'] },
  { id: 'stop', label: 'Stop the scroll', lines: ['STOP scrolling!', 'Don’t skip this', 'Watch this before you…', 'Read this twice', 'This will blow your mind', 'You need to see this'] },
  { id: 'listicle', label: 'Listicle / value', lines: ['3 mistakes you’re making', '5 tips in 30 seconds', 'The only 3 things that matter', 'Do this every morning', 'How I did it in 7 days', 'Free tool you must try'] },
  { id: 'story', label: 'Story / POV', lines: ['POV: it finally worked', 'Story time…', 'I almost quit — then this happened', 'What happened next shocked me', 'Day 1 vs Day 30', 'I tried it for 30 days'] },
  { id: 'contrarian', label: 'Contrarian', lines: ['Everyone is wrong about this', 'Stop doing this immediately', 'Unpopular opinion:', 'This is a total waste of money', 'Forget what you were told'] },
  { id: 'promo', label: 'Giveaway / promo', lines: ['GIVEAWAY', 'FREE GIVEAWAY', 'WIN THIS', 'NEW DROP', 'LIMITED OFFER', 'LIVE NOW'] },
  { id: 'sinhala', label: 'සිංහල', sinhala: true, lines: ['මේක බලන්නම ඕනේ!', 'මේක දැනගෙන හිටියද?', 'පොඩ්ඩක් ඉන්න!', 'අන්තිමට බලන්න', 'කවුරුත් කියන්නේ නැති රහස', 'මේ වැරැද්ද කරන්න එපා'] },
]

// ───────────────────────── style packs ─────────────────────────
export interface StylePack {
  id: string
  label: string
  description: string
  /** Colour preset id (COLOR_PRESETS). */
  color: string
  /** Lighting preset id (LIGHTING_PRESETS) + strength. */
  light: string
  lightIntensity: number
  /** Caption preset id (CAPTION_PRESETS). */
  caption: string
  /** Hook template id + default text. */
  hook: string
  hookText: string
  /** Suggested auto-cut settings (applied by the UI as a job); null = leave pacing alone. */
  autoCut: { minSilence: number; pad: number; zoom: number } | null
  /** Sound effect placed on every cut by auto-cut (null = none). */
  cutSfx: string | null
  platform: string | null
  /** where the pack is meant to be posted, and what kind of video it suits */
  for: PackPlatform[]
  kind: string
  /** large title behind the person instead of a hook title */
  title?: TitleStyleId
  /** seconds of edge light at the start; 0 = none */
  glow?: number
  blurBackground?: boolean
  punch?: boolean
  dissolve?: boolean
  voiceEq?: boolean
}

export type PackPlatform = 'youtube' | 'tiktok' | 'instagram'

export const STYLE_PACKS: StylePack[] = [
  { id: 'behind-head', label: 'Behind-Head Title', description: 'A huge title behind you, punch-in zooms and a clean voice.',
    color: 'tiktok-vivid', light: 'soft-studio', lightIntensity: 0.6, caption: 'one-word', hook: 'clean-bold', hookText: 'If the VIDEOS', autoCut: { minSilence: 0.4, pad: 0.07, zoom: 1 }, platform: 'reels', cutSfx: null,
    for: ['tiktok', 'instagram'], kind: 'Creator', title: 'stack', punch: true, voiceEq: true },
  { id: 'apple-glow', label: 'Glow Intro', description: 'Moving colour light round the screen while a glowing title opens the video.',
    color: 'clean-corporate', light: 'soft-studio', lightIntensity: 0.6, caption: 'glass-dark', hook: 'neon-hook', hookText: 'THE SECRET', autoCut: null, platform: 'tiktok', cutSfx: null,
    for: ['tiktok', 'instagram', 'youtube'], kind: 'Tech', title: 'glow', glow: 4, punch: true },
  { id: 'ig-portrait', label: 'Portrait Bokeh', description: '4:5 feed post with a blurred background and soft captions.',
    color: 'beauty-glow', light: 'window-light', lightIntensity: 0.6, caption: 'pill-pink', hook: 'clean-bold', hookText: 'Something I learned', autoCut: null, platform: 'portrait', cutSfx: null,
    for: ['instagram'], kind: 'Feed post', blurBackground: true, voiceEq: true },
  { id: 'yt-long', label: 'YouTube Pro', description: 'Film colour, cross-dissolves, clear voice and a giant title behind you.',
    color: 'cinematic-warm', light: 'soft-studio', lightIntensity: 0.6, caption: 'professional', hook: 'clean-bold', hookText: 'FOCUS', autoCut: { minSilence: 0.7, pad: 0.15, zoom: 1 }, platform: 'youtube-hd', cutSfx: null,
    for: ['youtube'], kind: 'Long video', title: 'mega', dissolve: true, voiceEq: true },
  { id: 'yt-shorts-bokeh', label: 'Shorts Spotlight', description: 'Blurred background, comic title behind you and fast zooms.',
    color: 'hype-sports', light: 'rim-glow', lightIntensity: 0.5, caption: 'comic-marker', hook: 'comic-shout', hookText: 'WAIT!', autoCut: { minSilence: 0.3, pad: 0.05, zoom: 1 }, platform: 'shorts', cutSfx: 'whoosh',
    for: ['youtube', 'tiktok'], kind: 'Shorts', title: 'outline', blurBackground: true, punch: true },
  { id: 'viral-talking-head', label: 'Viral Talking Head', description: 'Punchy colour, ring light, Hormozi-style captions, tight cuts with zoom punches.',
    color: 'tiktok-vivid', light: 'ring-light', lightIntensity: 0.8, caption: 'hormozi', hook: 'stop-scrolling', hookText: 'STOP scrolling!', autoCut: { minSilence: 0.35, pad: 0.06, zoom: 1.1 }, platform: 'tiktok', cutSfx: 'swipe', for: ['tiktok', 'instagram'], kind: 'Talking head' },
  { id: 'mrbeast-energy', label: 'High-energy Challenge', description: 'Loud colour, comic captions and an aggressive jump-cut pace.',
    color: 'hype-sports', light: 'rim-glow', lightIntensity: 0.6, caption: 'mrbeast', hook: 'comic-shout', hookText: 'You won’t believe this', autoCut: { minSilence: 0.3, pad: 0.04, zoom: 1.12 }, platform: 'shorts', cutSfx: 'whoosh', for: ['youtube', 'tiktok'], kind: 'Challenge' },
  { id: 'podcast-clip', label: 'Podcast Clip', description: 'Warm studio look, readable captions, gentle silence trimming.',
    color: 'podcast-studio', light: 'soft-studio', lightIntensity: 0.7, caption: 'youtube-explainer', hook: 'pov-card', hookText: 'The one thing nobody says about this', autoCut: { minSilence: 0.6, pad: 0.12, zoom: 1.06 }, platform: 'reels', cutSfx: null, for: ['instagram', 'youtube'], kind: 'Podcast' },
  { id: 'aesthetic-vlog', label: 'Aesthetic Vlog', description: 'Golden warmth, golden-hour light and soft script captions.',
    color: 'golden-vlog', light: 'golden-hour', lightIntensity: 0.7, caption: 'soft-pastel', hook: 'clean-bold', hookText: 'A day in my life', autoCut: null, platform: 'reels', cutSfx: null, for: ['instagram'], kind: 'Vlog' },
  { id: 'cinematic-story', label: 'Cinematic Story', description: 'Film colour, dramatic light, restrained subtitles and a quiet reveal hook.',
    color: 'cinematic-warm', light: 'dramatic', lightIntensity: 0.5, caption: 'cinema', hook: 'typewriter', hookText: 'This is the story nobody told you', autoCut: null, platform: 'youtube-hd', cutSfx: null, for: ['youtube'], kind: 'Story' },
  { id: 'neon-gaming', label: 'Neon Gaming', description: 'RGB colour, neon light, karaoke captions and fast cuts.',
    color: 'gaming-rgb', light: 'neon-night', lightIntensity: 0.6, caption: 'gaming-green', hook: 'neon-hook', hookText: 'INSANE clutch', autoCut: { minSilence: 0.35, pad: 0.05, zoom: 1.1 }, platform: 'shorts', cutSfx: 'glitch', for: ['youtube', 'tiktok'], kind: 'Gaming' },
  { id: 'edu-explainer', label: 'Educational Explainer', description: 'Clean bright look, boxed captions, listicle-style hook.',
    color: 'clean-corporate', light: 'soft-studio', lightIntensity: 0.6, caption: 'tag-black', hook: 'highlight-box', hookText: '3 mistakes you’re making', autoCut: { minSilence: 0.5, pad: 0.1, zoom: 1.05 }, platform: 'youtube-hd', cutSfx: null, for: ['youtube'], kind: 'Education' },
  { id: 'beauty-glow', label: 'Beauty & Lifestyle', description: 'High-key glow, pastel captions, relatable POV hook.',
    color: 'beauty-glow', light: 'high-key-beauty', lightIntensity: 0.7, caption: 'lavender-soft', hook: 'pov-card', hookText: 'POV: you finally found it', autoCut: { minSilence: 0.5, pad: 0.1, zoom: 1.05 }, platform: 'reels', cutSfx: null, for: ['instagram'], kind: 'Beauty' },
  { id: 'travel-reel', label: 'Travel Reel', description: 'Vibrant landscapes, sunset glow and bold impact captions.',
    color: 'travel-pop', light: 'sunset-glow', lightIntensity: 0.5, caption: 'bebas-impact', hook: 'clean-bold', hookText: 'Hidden gem you must visit', autoCut: null, platform: 'reels', cutSfx: null, for: ['instagram'], kind: 'Travel' },
  { id: 'food-reel', label: 'Food Reel', description: 'Warm, appetising colour with highlight-box captions.',
    color: 'food-delicious', light: 'window-light', lightIntensity: 0.6, caption: 'highlight-box', hook: 'highlight-box', hookText: 'Wait for the last bite', autoCut: { minSilence: 0.45, pad: 0.08, zoom: 1.06 }, platform: 'tiktok', cutSfx: 'swipe', for: ['tiktok', 'instagram'], kind: 'Food' },
  { id: 'moody-edit', label: 'Moody Edit', description: 'Matte moody grade, low-key light and minimal subtitles.',
    color: 'matte-moody', light: 'low-key-noir', lightIntensity: 0.5, caption: 'minimal', hook: 'typewriter', hookText: 'Some things stay with you', autoCut: null, platform: 'reels', cutSfx: null, for: ['instagram'], kind: 'Mood' },
  { id: 'sinhala-viral', label: 'සිංහල Viral', description: 'Vivid colour, ring light, Sigiri captions and a Sinhala hook.',
    color: 'tiktok-vivid', light: 'ring-light', lightIntensity: 0.7, caption: 'sinhala-sigiri', hook: 'sinhala-bold', hookText: 'මේක බලන්නම ඕනේ!', autoCut: { minSilence: 0.4, pad: 0.08, zoom: 1.08 }, platform: 'tiktok', cutSfx: 'swipe', for: ['tiktok', 'instagram', 'youtube'], kind: 'සිංහල' },
]
export const stylePackById = (id: string) => STYLE_PACKS.find((p) => p.id === id)

/** Auto-cut intensity presets for the UI (silence removal + optional zoom punches). */
export const AUTOCUT_LEVELS = [
  { id: 'gentle', label: 'Gentle', description: 'Trim long pauses only — keeps a natural pace.', minSilence: 0.8, pad: 0.15, zoom: 1 },
  { id: 'tight', label: 'Tight', description: 'Removes most dead air — the standard social-media pace.', minSilence: 0.4, pad: 0.08, zoom: 1.08 },
  { id: 'aggressive', label: 'Aggressive jump cuts', description: 'Cuts every breath and pause. Fast, high-retention.', minSilence: 0.25, pad: 0.04, zoom: 1.12 },
] as const
