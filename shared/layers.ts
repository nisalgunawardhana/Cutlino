/**
 * Colour / gradient layers: translucent gradients and colour washes that sit on top of the video
 * (below text and captions). Each is an ordinary `background` clip with alpha stops and a blend mode,
 * so it can be moved, trimmed, faded and edited like any other clip.
 */
import type { BackgroundSpec, BlendMode } from './types'

type Gradient = Extract<BackgroundSpec, { kind: 'gradient' }>
export interface LayerPreset { id: string; label: string; description: string; spec: Gradient; blend: BlendMode; opacity: number }

const lin = (from: string, to: string, angle: number, extra: Partial<Gradient> = {}): Gradient => ({ kind: 'gradient', from, to, angle, shape: 'linear', ...extra })
const rad = (from: string, to: string, cx: number, cy: number, radius: number, extra: Partial<Gradient> = {}): Gradient => ({ kind: 'gradient', from, to, angle: 0, shape: 'radial', cx, cy, radius, ...extra })

export const LAYER_PRESETS: LayerPreset[] = [
  // readability
  { id: 'bottom-shade', label: 'Bottom shade', description: 'Dark fade from the bottom — makes captions pop on any footage.', spec: lin('#000000', '#000000', 0, { fromAlpha: 0.85, toAlpha: 0, stop: 0.5 }), blend: 'normal', opacity: 1 },
  { id: 'top-shade', label: 'Top shade', description: 'Dark fade from the top — for titles and hooks.', spec: lin('#000000', '#000000', 180, { fromAlpha: 0.8, toAlpha: 0, stop: 0.42 }), blend: 'normal', opacity: 1 },
  { id: 'caption-band', label: 'Caption band', description: 'Soft dark band behind the lower third.', spec: lin('#000000', '#000000', 0, { fromAlpha: 0.7, toAlpha: 0, stop: 0.3 }), blend: 'normal', opacity: 1 },
  { id: 'dim', label: 'Dim', description: 'Even darkening to push the video back behind text.', spec: lin('#000000', '#000000', 0, { fromAlpha: 0.35, toAlpha: 0.35 }), blend: 'normal', opacity: 1 },
  { id: 'fade-black', label: 'Fade to black', description: 'Strong bottom fade for outros and end cards.', spec: lin('#000000', '#000000', 0, { fromAlpha: 1, toAlpha: 0, stop: 0.8 }), blend: 'normal', opacity: 1 },
  // colour grading looks
  { id: 'sunset-wash', label: 'Sunset wash', description: 'Orange to magenta soft light over the whole frame.', spec: lin('#ff7a18', '#af002d', 160), blend: 'softlight', opacity: 0.7 },
  { id: 'duotone-pink-blue', label: 'Pink–blue duotone', description: 'Neon pink to electric blue — music and night content.', spec: lin('#ff3d8b', '#3b4bff', 135), blend: 'overlay', opacity: 0.55 },
  { id: 'teal-orange', label: 'Teal & orange sky', description: 'Teal top, orange bottom — cinematic colour split.', spec: lin('#ff8a1f', '#0b7a8a', 0), blend: 'overlay', opacity: 0.5 },
  { id: 'purple-haze', label: 'Purple haze', description: 'Violet to cyan screen glow.', spec: lin('#6a00ff', '#00d4ff', 120), blend: 'screen', opacity: 0.32 },
  { id: 'moon-blue', label: 'Moonlight blue', description: 'Cold blue multiply for night scenes.', spec: lin('#1a2a6c', '#4b6cb7', 180), blend: 'multiply', opacity: 0.55 },
  { id: 'rose-tint', label: 'Rose tint', description: 'Soft pink colour wash — beauty and lifestyle.', spec: lin('#ff6b9a', '#ff6b9a', 0), blend: 'softlight', opacity: 0.55 },
  { id: 'mint-tint', label: 'Mint tint', description: 'Fresh green-teal wash.', spec: lin('#2bd9a5', '#2bd9a5', 0), blend: 'overlay', opacity: 0.3 },
  { id: 'warm-tint', label: 'Warm tint', description: 'Cosy amber wash.', spec: lin('#ffb347', '#ffb347', 0), blend: 'softlight', opacity: 0.5 },
  // light effects
  { id: 'light-leak', label: 'Light leak', description: 'Warm glow bleeding in from the top-left corner.', spec: rad('#ffb347', '#ffb347', 0.05, 0.05, 0.9, { fromAlpha: 0.9, toAlpha: 0 }), blend: 'screen', opacity: 0.85 },
  { id: 'golden-glow', label: 'Golden glow', description: 'Warm sunlight from the right.', spec: rad('#ffcf6e', '#ffcf6e', 0.95, 0.35, 1.0, { fromAlpha: 0.9, toAlpha: 0 }), blend: 'screen', opacity: 0.6 },
  { id: 'spot-vignette', label: 'Spotlight', description: 'Clear centre, darker edges.', spec: rad('#000000', '#000000', 0.5, 0.45, 0.9, { fromAlpha: 0, toAlpha: 0.75, stop: 1 }), blend: 'normal', opacity: 1 },
  { id: 'cool-glow', label: 'Cool glow', description: 'Blue rim light from the left.', spec: rad('#5ac8ff', '#5ac8ff', 0.0, 0.5, 0.9, { fromAlpha: 0.8, toAlpha: 0 }), blend: 'screen', opacity: 0.55 },
]
export const layerPresetById = (id: string) => LAYER_PRESETS.find((p) => p.id === id)

export const BLEND_LABELS: Record<BlendMode, string> = {
  normal: 'Normal', multiply: 'Multiply (darken)', screen: 'Screen (lighten)', overlay: 'Overlay (contrast)', softlight: 'Soft light', hardlight: 'Hard light',
  lighten: 'Lighten', darken: 'Darken', addition: 'Add (glow)', exclusion: 'Exclusion',
}
