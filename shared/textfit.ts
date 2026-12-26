// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** Rough average glyph advance (in em) of the title fonts, used to size big single-word titles so they fill the frame. */
const ADVANCE: Record<string, number> = {
  'Bebas Neue': 0.31, Anton: 0.42, 'Archivo Black': 0.68, Montserrat: 0.66, Poppins: 0.62, Inter: 0.62, 'Luckiest Guy': 0.6,
  'Bowlby One': 0.7, 'Permanent Marker': 0.55, Pacifico: 0.55, Bangers: 0.5, 'Noto Sans Sinhala': 0.62, 'AF Sigiri': 0.62,
  Oswald: 0.45, 'Lilita One': 0.55, 'Titan One': 0.66, 'Paytone One': 0.63, 'Russo One': 0.63, Righteous: 0.58, Staatliches: 0.44, Kanit: 0.59, 'Alfa Slab One': 0.7, 'Black Ops One': 0.66, Chewy: 0.48, Shrikhand: 0.68, 'Abril Fatface': 0.6, 'Playfair Display': 0.58, Lobster: 0.52, Satisfy: 0.49, 'Great Vibes': 0.64, Kalam: 0.54, 'Special Elite': 0.59, Monoton: 0.78, 'Press Start 2P': 1.0, 'Noto Serif Sinhala': 0.62, 'Abhaya Libre': 0.54, 'Gemunu Libre': 0.47, Yaldevi: 0.57, 'Stick No Bills': 0.47, Maname: 0.56,
}
/** Largest font size (px at the 1080 reference) at which the longest line of `text` fits `fill` of the text box. */
export function fitFontSize(text: string, font: string, frameWidth: number, maxSize = 400, fill = 0.95, uppercase = false): number {
  const lines = (uppercase ? text.toLocaleUpperCase() : text).split(/\r?\n/)
  const longest = Math.max(1, ...lines.map((l) => [...l].length))
  const sizeFor = (ADVANCE[font] ?? 0.6) * longest
  // preview/export text box is 82 % of the frame; leave room for outline + glow
  const size = (frameWidth * 0.82 * fill) / sizeFor
  return Math.round(Math.max(24, Math.min(maxSize, size)))
}
