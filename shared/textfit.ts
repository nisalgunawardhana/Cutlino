/** Rough average glyph advance (in em) of the title fonts, used to size big single-word titles so they fill the frame. */
const ADVANCE: Record<string, number> = {
  'Bebas Neue': 0.31, Anton: 0.42, 'Archivo Black': 0.68, Montserrat: 0.66, Poppins: 0.62, Inter: 0.62, 'Luckiest Guy': 0.6,
  'Bowlby One': 0.7, 'Permanent Marker': 0.55, Pacifico: 0.55, Bangers: 0.5, 'Noto Sans Sinhala': 0.62, 'AF Sigiri': 0.62,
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
