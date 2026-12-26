// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Renders glass-style social handle animations with a transparent background (ProRes 4444 .mov).
// Edit HANDLES below, then run:  npm run social      (needs Google Chrome installed)
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')
const ffmpeg = require('ffmpeg-static')
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const NAME = 'Nisal Gunawardhana'
const TITLE = "Let's connect"
const HANDLES = [
  ['linkedin', 'LinkedIn', 'in/nisalgunawardhana'],
  ['web', 'Website', 'nisalgunawardhana.com'],
  ['instagram', 'Instagram', '@thenisals'],
  ['facebook', 'Facebook', NAME],
  ['x', 'X (Twitter)', '@thenisals'],
  ['whatsapp', 'WhatsApp Channel', NAME],
  ['github', 'GitHub', 'nisalgunawardhana'],
  ['tiktok', 'TikTok', '@thenisals'],
]

const svg = (body) => `<svg viewBox="0 0 24 24" fill="#fff">${body}</svg>`
const stroke = 'fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
const BRANDS = {
  linkedin: ['#0a66c2', svg('<path d="M4.98 3.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM3 9.75h4V21H3zM9.5 9.75h3.8v1.55c.55-1 1.9-1.85 3.7-1.85 3.3 0 4 2.1 4 4.95V21h-4v-5.8c0-1.4-.03-3.05-1.9-3.05-1.9 0-2.2 1.45-2.2 2.95V21h-3.9z"/>')],
  web: ['linear-gradient(135deg,#7c5cff,#22d3ee)', svg(`<g ${stroke}><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 3.8 5.5 3.8 9S14.600 18.500 12 21c-2.6-2.500-3.800-5.500-3.800-9S9.400 5.500 12 3z"/></g>`)],
  instagram: ['radial-gradient(circle at 30% 107%,#fdf497 0%,#fd5949 45%,#d6249f 60%,#285aeb 90%)', svg(`<g ${stroke}><rect x="3" y="3" width="18" height="18" rx="5.500"/><circle cx="12" cy="12" r="4.200"/></g><circle cx="17.300" cy="6.700" r="1.400"/>`)],
  facebook: ['#1877f2', svg('<path d="M13.6 22v-8.2h2.75l.41-3.2H13.6V8.56c0-.93.26-1.56 1.59-1.56h1.7V4.14A22.7 22.7 0 0014.41 4c-2.45 0-4.12 1.5-4.12 4.24v2.36H7.52v3.2h2.77V22z"/>')],
  x: ['#000', svg('<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>')],
  whatsapp: ['#25d366', svg(`<path ${stroke} d="M3 21l1.650-4.800A9 9 0 1112 21a9 9 0 01-4.300-1.100z"/><path d="M8.800 7.300c.3-.3.900-.3 1.100.1l1 2.300c.1.300-.5 1-.8 1.300.8 1.700 2 2.900 3.800 3.700.4-.4.9-1.200 1.200-1.200l2.200 1.100c.4.200.1 1.500-.6 2-.9.800-2.2.900-3.700.4-3.100-1.100-5.600-3.700-6.300-6.200-.3-1.400.4-2.700 2.100-3.500z"/>`)],
  github: ['#24292f', svg('<path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 007.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.7 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 015.78 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0023.500 12C23.500 5.650 18.350.5 12 .5z"/>')],
  tiktok: ['#010101', svg('<path d="M16.600 2.500c.35 2.700 1.900 4.350 4.500 4.550v3.100a8 8 0 01-4.450-1.400v6.550c0 8.300-9.050 10.900-12.700 4.950-2.350-3.800-.9-10.500 6.600-10.750v3.300c-.55.1-1.150.25-1.700.45-1.650.55-2.600 1.600-2.3 3.450.5 3.500 6.900 4.550 6.350-2.300V2.500z" style="filter:drop-shadow(-1px 0 #25f4ee) drop-shadow(1px 0 #fe2c55)"/>')],
}

const font = (family, file) => `@font-face{font-family:'${family}';src:url(data:font/ttf;base64,${readFileSync(resolve(ROOT, 'fonts', file)).toString('base64')});font-weight:100 900}`

const html = (mode, W, H) => {
  const vertical = H > W
  const u = Math.min(W, H) / 1080
  const card = ([id, label, handle], i) => `<div class="glass card" id="c${i}"><div class="icon" style="background:${BRANDS[id][0]}">${BRANDS[id][1]}</div><div><div class="label">${label}</div><div class="handle">${handle}</div></div><i class="sheen"></i></div>`
  const outro = `<div id="stack"><div class="glass title" id="title"><b>${TITLE}</b><span>${NAME}</span><i class="sheen"></i></div><div id="grid">${HANDLES.map(card).join('')}</div></div>`
  const lower = `<div id="lower">${HANDLES.map(card).join('')}</div>`
  return `<!doctype html><style>${font('Inter', 'Inter.ttf')}${font('Montserrat', 'Montserrat.ttf')}
  *{margin:0;padding:0;box-sizing:border-box} html,body{width:${W}px;height:${H}px;background:transparent;overflow:hidden;font-family:Inter;color:#fff}
  .glass{position:relative;overflow:hidden;border-radius:${30 * u}px;
    background:linear-gradient(135deg,rgba(255,255,255,.30),rgba(255,255,255,.06) 45%,rgba(255,255,255,.14)),rgba(18,20,36,.46);
    box-shadow:inset 0 0 0 ${1.5 * u}px rgba(255,255,255,.34),inset 0 ${2 * u}px 0 rgba(255,255,255,.45),inset 0 ${-14 * u}px ${30 * u}px rgba(255,255,255,.07),0 ${18 * u}px ${44 * u}px rgba(0,0,0,.30)}
  .card{display:flex;align-items:center;gap:${24 * u}px;padding:${18 * u}px ${28 * u}px ${18 * u}px ${18 * u}px}
  .icon{width:${92 * u}px;height:${92 * u}px;flex:none;border-radius:${24 * u}px;display:grid;place-items:center;box-shadow:inset 0 0 0 ${1.5 * u}px rgba(255,255,255,.35),0 ${8 * u}px ${22 * u}px rgba(0,0,0,.35)}
  .icon svg{width:58%;height:58%}
  .label{font-size:${22 * u}px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;opacity:.75;text-shadow:0 1px 3px rgba(0,0,0,.5)}
  .handle{font-size:${34 * u}px;font-weight:700;white-space:nowrap;text-shadow:0 ${2 * u}px ${8 * u}px rgba(0,0,0,.5)}
  .sheen{position:absolute;top:-20%;bottom:-20%;left:0;width:${140 * u}px;background:linear-gradient(90deg,transparent,rgba(255,255,255,.32),transparent);transform:translateX(-200%) skewX(-18deg)}
  #stack{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:${(vertical ? 24 : 40) * u}px}
  .title{text-align:center;padding:${22 * u}px ${70 * u}px}
  .title b{display:block;font:800 ${64 * u}px Montserrat;text-shadow:0 ${3 * u}px ${14 * u}px rgba(0,0,0,.45)}
  .title span{font-size:${28 * u}px;font-weight:500;opacity:.85}
  #grid{display:grid;grid-template-columns:repeat(${vertical ? 1 : 2},${(vertical ? 760 : 680) * u}px);gap:${22 * u}px}
  #lower .card{position:absolute;bottom:${(vertical ? 420 : 84) * u}px;${vertical ? 'left:50%' : `left:${84 * u}px`};min-width:${600 * u}px}
  </style>${mode === 'outro' ? outro : lower}<script>
  const u=${u}, mode=${JSON.stringify(mode)}, centred=${vertical}, N=${HANDLES.length}
  const clamp=(v)=>Math.min(1,Math.max(0,v))
  const back=(p)=>1+2.4*Math.pow(p-1,3)+1.4*Math.pow(p-1,2)   // overshoots a little, then settles
  const out=(p)=>p*p*p
  // one glass panel: springs in at 'a', leaves at 'b', a light sweep crosses it at 'a + .55'
  function panel(el,t,a,b,base,dx,dy){
    const i=clamp((t-a)/.6), o=clamp((t-b)/.4), e=back(i)
    el.style.opacity=clamp(i*2.2)*(1-out(o))
    el.style.transform=base+' translate('+((1-e)*dx-out(o)*dx*.6)*u+'px,'+((1-e)*dy+out(o)*40)*u+'px) scale('+(.86+.14*e-.06*o)+')'
    el.style.filter=i<1||o>0?'blur('+((1-clamp(i*1.6))*14+o*12)*u+'px)':'none'
    const s=clamp((t-a-.55)/.9)
    el.querySelector('.sheen').style.transform='translateX('+(-200*u+s*(el.offsetWidth+400*u))+'px) skewX(-18deg)'
  }
  window.render=(t,dur,slot)=>{
    if(mode==='outro'){
      panel(document.getElementById('title'),t,.1,dur-.75,'',0,-70)
      for(let i=0;i<N;i++) panel(document.getElementById('c'+i),t,.45+i*.13,dur-.7+i*.03,'',centred?0:(i%2?90:-90),60)
    } else {
      for(let i=0;i<N;i++){
        const el=document.getElementById('c'+i), a=i*slot
        el.style.display=t>=a&&t<a+slot?'flex':'none'
        if(el.style.display==='flex') panel(el,t,a,a+slot-.42,centred?'translateX(-50%)':'',centred?0:-160,centred?90:0)
      }
    }
  }
  </script>`
}

const FPS = 30, SLOT = 2.6
const VIDEOS = [
  { file: 'socials-all-landscape.mov', mode: 'outro', W: 1920, H: 1080, dur: 8 },
  { file: 'socials-all-vertical.mov', mode: 'outro', W: 1080, H: 1920, dur: 8 },
  { file: 'socials-lower-third-landscape.mov', mode: 'lower', W: 1920, H: 1080, dur: SLOT * HANDLES.length },
  { file: 'socials-lower-third-vertical.mov', mode: 'lower', W: 1080, H: 1920, dur: SLOT * HANDLES.length },
]

const outDir = resolve(ROOT, 'social')
mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const v of VIDEOS) {
    const page = await browser.newPage({ viewport: { width: v.W, height: v.H } })
    await page.setContent(html(v.mode, v.W, v.H))
    await page.evaluate(() => document.fonts.ready)
    const enc = spawn(ffmpeg, ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-qscale:v', '11', '-vendor', 'apl0', resolve(outDir, v.file)], { stdio: ['pipe', 'inherit', 'inherit'] })
    const done = new Promise((ok, fail) => enc.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited ${code}`)))))
    for (let f = 0; f < Math.round(v.dur * FPS); f++) {
      await page.evaluate(([t, dur, slot]) => window.render(t, dur, slot), [f / FPS, v.dur, SLOT])
      const png = await page.screenshot({ omitBackground: true })
      if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once('drain', r))
    }
    enc.stdin.end()
    await done
    await page.close()
    console.log(`✓ social/${v.file}  (${v.dur.toFixed(1)}s)`)
  }
} finally { await browser.close() }
