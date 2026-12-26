// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { TextStyle, TextAnimation } from './types'

/** Ready-made titles, looks and animations for the Text panel. Sizes are px at the 1080 reference. */
export const TEXT_ANIMATIONS: { value: TextAnimation; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' }, { value: 'pop', label: 'Pop' }, { value: 'zoom-out', label: 'Zoom out' },
  { value: 'blur-in', label: 'Blur in' }, { value: 'slide-up', label: 'Slide up' }, { value: 'slide-down', label: 'Slide down' },
  { value: 'slide-left', label: 'Slide left' }, { value: 'slide-right', label: 'Slide right' }, { value: 'typewriter', label: 'Typewriter' },
]

export interface TextLayerSpec { content: string; style: Partial<TextStyle>; anim: TextAnimation; x?: number; y: number }
export const TEMPLATE_CATEGORIES = ['Titles', 'Lower thirds', 'Social', 'Promo', 'Quotes', 'Lists', 'සිංහල'] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]
export interface TextTemplate { label: string; category: TemplateCategory; layers: TextLayerSpec[] }

const one = (category: TemplateCategory, label: string, content: string, style: Partial<TextStyle>, anim: TextAnimation, y = 0, x = 0): TextTemplate =>
  ({ label, category, layers: [{ content, style, anim, x, y }] })

const flat: Partial<TextStyle> = { outlineWidth: 0, shadow: 0 }
const boxed = (boxColor: string, color = '#ffffff', boxOpacity = 1): Partial<TextStyle> => ({ ...flat, box: true, boxColor, boxOpacity, color })
const display = (font: string, size: number, extra: Partial<TextStyle> = {}): Partial<TextStyle> => ({ font, size, weight: 400, uppercase: true, ...extra })
const sans = (font: string, size: number, weight: number, extra: Partial<TextStyle> = {}): Partial<TextStyle> => ({ font, size, weight, ...extra })
const glow = (glowColor: string, color = '#ffffff'): Partial<TextStyle> => ({ ...flat, color, glow: 46, glowColor })
const sinhala = (size: number, extra: Partial<TextStyle> = {}): Partial<TextStyle> => sans('Noto Sans Sinhala', size, 800, { outlineWidth: 6, ...extra })

export const TEXT_TEMPLATES: TextTemplate[] = [
  one('Titles', 'Big title', 'Your Title', sans('Montserrat', 130, 900, { outlineWidth: 6 }), 'pop'),
  one('Titles', 'Subtitle', 'A supporting line', sans('Inter', 64, 500, { outlineWidth: 3 }), 'fade', 0.12),
  one('Titles', 'Glow title', 'BIG NEWS', display('Bebas Neue', 270, glow('#ff3d8b')), 'pop', -0.3),
  one('Titles', 'Impact', 'WAIT FOR IT', display('Anton', 150, { color: '#ffe600', outlineWidth: 8 }), 'pop', -0.05),
  one('Titles', 'Typewriter', 'Once upon a time…', sans('Inter', 70, 600), 'typewriter', 0.25),
  one('Titles', 'Cinematic', 'THE JOURNEY', display('Bebas Neue', 160, { ...flat, shadow: 6 }), 'blur-in'),
  one('Titles', 'Neon', 'NIGHT MODE', display('Bebas Neue', 180, glow('#22d3ee', '#a5f3fc')), 'blur-in'),
  one('Titles', 'Comic', 'BOOM!', display('Bangers', 220, { color: '#ffd400', outlineColor: '#111111', outlineWidth: 12, shadow: 6 }), 'zoom-out'),
  one('Titles', 'Handwritten', 'my little story', sans('Pacifico', 100, 400, { outlineWidth: 0, shadow: 6 }), 'fade'),
  { label: 'Title + subtitle', category: 'Titles', layers: [
    { content: 'MAIN HEADLINE', style: display('Anton', 140, { outlineWidth: 4 }), anim: 'slide-down', y: -0.06 },
    { content: 'and the line that explains it', style: sans('Inter', 52, 500, { outlineWidth: 3 }), anim: 'slide-up', y: 0.08 },
  ] },

  one('Lower thirds', 'Lower third', 'Name Surname\nRole · Company', { ...sans('Poppins', 54, 700), ...boxed('#000000', '#ffffff', 0.65), align: 'left' }, 'slide-up', 0.32, -0.18),
  one('Lower thirds', 'Accent name bar', 'Name Surname', { ...sans('Montserrat', 58, 800), ...boxed('#7c5cff'), align: 'left' }, 'slide-right', 0.3, -0.18),
  one('Lower thirds', 'Light name card', 'Name Surname\nJob title', { ...sans('Inter', 50, 700), ...boxed('#ffffff', '#111111'), align: 'left' }, 'slide-right', 0.3, -0.18),
  one('Lower thirds', 'News ticker', 'BREAKING NEWS', { ...display('Archivo Black', 52), ...boxed('#d61f26') }, 'slide-left', 0.38),
  one('Lower thirds', 'Location tag', '📍 Colombo, Sri Lanka', { ...sans('Poppins', 46, 700), ...boxed('#000000', '#ffffff', 0.6), align: 'left' }, 'fade', -0.38, -0.2),

  one('Social', 'Subscribe', 'SUBSCRIBE 🔔', { ...display('Anton', 84), ...boxed('#e62117') }, 'pop', 0.3),
  one('Social', 'Follow me', 'Follow for more 👉', { ...sans('Poppins', 60, 700), ...boxed('#111111', '#ffffff', 0.85) }, 'slide-up', 0.3),
  one('Social', 'Like & share', 'LIKE • COMMENT • SHARE', display('Bebas Neue', 90, { outlineWidth: 6 }), 'slide-up', 0.32),
  one('Social', 'Handle', '@yourname', sans('Inter', 52, 700, { outlineWidth: 4 }), 'fade', 0.4),
  one('Social', 'Link in bio', 'LINK IN BIO ⬇️', { ...display('Archivo Black', 60), ...boxed('#ffd400', '#111111') }, 'pop', 0.24),
  one('Social', 'Comment prompt', 'What do you think? 💬', { ...sans('Poppins', 58, 700), ...boxed('#ffffff', '#111111') }, 'zoom-out', -0.3),

  one('Promo', 'Giveaway', 'GIVEAWAY', display('Bebas Neue', 270, glow('#ff3d8b')), 'pop', -0.3),
  one('Promo', 'Sale', 'SALE', display('Anton', 280, { color: '#ff3b3b', outlineColor: '#ffffff', outlineWidth: 14 }), 'zoom-out', -0.2),
  { label: 'Offer + price', category: 'Promo', layers: [
    { content: 'LIMITED OFFER', style: { ...display('Archivo Black', 60), ...boxed('#111111') }, anim: 'slide-down', y: -0.14 },
    { content: '50% OFF', style: display('Anton', 210, { color: '#ffd400', outlineWidth: 10 }), anim: 'pop', y: 0.04 },
  ] },
  one('Promo', 'New', 'NEW', { ...display('Archivo Black', 90), ...boxed('#12b76a') }, 'pop', -0.36, 0.28),
  one('Promo', 'Coming soon', 'COMING SOON', display('Bebas Neue', 170, glow('#9b5cff')), 'blur-in'),
  one('Promo', 'Premium', 'PREMIUM', display('Bebas Neue', 240, { color: '#f5c542', outlineColor: '#111111', outlineWidth: 6, shadow: 8 }), 'zoom-out', -0.28),
  one('Promo', 'Winner', 'WINNER 🏆', display('Luckiest Guy', 150, { color: '#ffd400', outlineColor: '#111111', outlineWidth: 10 }), 'pop'),

  { label: 'Quote + author', category: 'Quotes', layers: [
    { content: '“Say something\nworth remembering.”', style: sans('Montserrat', 66, 700, { outlineWidth: 0, shadow: 6 }), anim: 'fade', y: -0.04 },
    { content: '— Author name', style: sans('Inter', 38, 500, { ...flat, color: '#ffd400', shadow: 4 }), anim: 'fade', y: 0.14 },
  ] },
  one('Quotes', 'Highlight note', 'This part matters', { ...sans('Poppins', 66, 700), ...boxed('#ffd400', '#111111') }, 'slide-right'),
  one('Quotes', 'Marker note', 'remember this!', sans('Permanent Marker', 90, 400, { color: '#ffe600', outlineWidth: 6 }), 'typewriter', -0.2),
  one('Quotes', 'Speech bubble', 'Wait… what? 🤔', { ...sans('Poppins', 60, 700), ...boxed('#ffffff', '#111111') }, 'pop', -0.25),

  one('Lists', 'Step number', 'STEP 1', { ...display('Archivo Black', 80), ...boxed('#7c5cff') }, 'slide-right', -0.34, -0.24),
  one('Lists', 'Top list', '#1', display('Anton', 260, { color: '#ffd400', outlineWidth: 12 }), 'zoom-out', -0.2),
  one('Lists', 'Checklist', '✅ First point\n✅ Second point\n✅ Third point', { ...sans('Inter', 56, 700, { outlineWidth: 4 }), align: 'left', lineSpacing: 1.4 }, 'slide-up'),
  one('Lists', 'Chapter card', 'CHAPTER 01\nGetting started', display('Bebas Neue', 120, { ...flat, shadow: 6 }), 'blur-in'),
  one('Lists', 'Pro tip', '💡 PRO TIP', { ...display('Archivo Black', 66), ...boxed('#111111', '#ffd400', 0.85) }, 'pop', -0.34),

  one('සිංහල', 'සිංහල title', 'ඔබගේ මාතෘකාව', sinhala(110), 'fade'),
  one('සිංහල', 'සිංහල glow', 'විශේෂ පුවතක්', sinhala(120, glow('#ff3d8b')), 'blur-in', -0.2),
  one('සිංහල', 'සිංහල lower third', 'නම මෙතැනට\nතනතුර', { ...sinhala(52), ...boxed('#000000', '#ffffff', 0.65), align: 'left' }, 'slide-up', 0.3, -0.18),
  one('සිංහල', 'සිංහල subscribe', 'Subscribe කරන්න 🔔', { ...sinhala(62), ...boxed('#e62117') }, 'pop', 0.3),
]

/** A look changes colours and effects only; content, size, font, alignment and timing stay. */
export type TextLook = Pick<TextStyle, 'color' | 'outlineColor' | 'outlineWidth' | 'shadow' | 'shadowColor' | 'box' | 'boxColor' | 'boxOpacity' | 'glow' | 'glowColor'>
const look = (p: Partial<TextLook>): TextLook => ({ color: '#ffffff', outlineColor: '#000000', outlineWidth: 0, shadow: 0, shadowColor: '#000000', box: false, boxColor: '#000000', boxOpacity: 0.6, glow: 0, glowColor: '#ffffff', ...p })
export const TEXT_LOOKS: { label: string; look: TextLook }[] = [
  { label: 'Clean', look: look({ shadow: 2 }) },
  { label: 'Outline', look: look({ outlineWidth: 6 }) },
  { label: 'Shadow', look: look({ shadow: 8 }) },
  { label: 'Yellow pop', look: look({ color: '#ffe600', outlineWidth: 8 }) },
  { label: 'Red alert', look: look({ color: '#ff3b3b', outlineColor: '#ffffff', outlineWidth: 8 }) },
  { label: 'Pink glow', look: look({ glow: 46, glowColor: '#ff3d8b' }) },
  { label: 'Blue glow', look: look({ glow: 46, glowColor: '#3b94f7' }) },
  { label: 'Gold', look: look({ color: '#f5c542', outlineColor: '#111111', outlineWidth: 5, shadow: 6 }) },
  { label: 'Dark box', look: look({ box: true, boxOpacity: 0.7 }) },
  { label: 'White box', look: look({ color: '#111111', box: true, boxColor: '#ffffff', boxOpacity: 1 }) },
  { label: 'Yellow box', look: look({ color: '#111111', box: true, boxColor: '#ffd400', boxOpacity: 1 }) },
  { label: 'Purple box', look: look({ box: true, boxColor: '#7c5cff', boxOpacity: 1 }) },
]

export const lookOf = (s: TextStyle): TextLook => look(Object.fromEntries(Object.keys(look({})).map((k) => [k, s[k as keyof TextLook]]).filter(([, v]) => v !== undefined)))
