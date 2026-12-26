// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** A drawn test picture for trying colour templates without footage: sky, greenery, a skin tone, and pure swatches. */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f78c4"/><stop offset=".7" stop-color="#a9cdea"/><stop offset="1" stop-color="#f6d9a8"/></linearGradient></defs>
<rect width="640" height="360" fill="url(#s)"/>
<circle cx="520" cy="80" r="38" fill="#fff1c2"/>
<path d="M0 230 L120 150 L230 222 L350 140 L500 235 L640 170 V360 H0Z" fill="#5d7f6a"/>
<path d="M0 285 C150 240 300 300 460 265 C540 248 600 262 640 255 V360 H0Z" fill="#3c6b3a"/>
<path d="M180 360 C190 275 235 245 300 245 C365 245 410 275 420 360Z" fill="#b8323f"/>
<rect x="278" y="205" width="44" height="52" rx="18" fill="#a9704c"/>
<ellipse cx="300" cy="170" rx="50" ry="60" fill="#c98d66"/>
<path d="M248 168 C240 92 362 90 352 170 C340 130 318 128 300 128 C275 128 258 140 248 168Z" fill="#231a16"/>
<circle cx="282" cy="170" r="5" fill="#2a1d17"/><circle cx="320" cy="170" r="5" fill="#2a1d17"/>
<path d="M285 200 Q300 212 318 200" stroke="#7c3f35" stroke-width="5" fill="none" stroke-linecap="round"/>
<g>${['#ffffff', '#808080', '#111111', '#e53935', '#43a047', '#1e88e5', '#fdd835'].map((c, i) => `<rect x="${462 + i * 24}" y="318" width="24" height="28" fill="${c}"/>`).join('')}</g>
</svg>`

export const SAMPLE_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
