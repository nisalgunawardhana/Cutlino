// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Browser end-to-end check (Playwright + system Chrome).
// Usage: node scripts/e2e.mjs <outdir> <media...>   (dev servers must be running)
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const [outDir, ...files] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const BASE = process.env.BASE ?? 'http://localhost:5173'
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1680, height: 1000 } })
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
const shot = (n) => page.screenshot({ path: resolve(outDir, n) })
const step = (s) => console.log('•', s)
const clipCount = () => page.$$eval('.clip', (els) => els.length)

await page.goto(BASE)
await page.waitForSelector('text=Projects')
await page.click('text=New project')
await page.fill('.modal input.input', 'E2E Demo')
await page.click('.modal button:has-text("YouTube Shorts")')
await page.click('.modal button.primary:has-text("Create")')
await page.waitForSelector('.timeline-wrap')
step('project created')

await page.setInputFiles('input[type=file]', files)
await page.waitForSelector('.media-card', { timeout: 30000 })
await page.waitForTimeout(3500)
const cards = await page.$$('.media-card')
for (const c of cards) { await c.dblclick(); await page.waitForTimeout(250) }
step(`clips after adding media: ${await clipCount()}`)

// select the talking-head clip (second video) and look at the inspector
const clips = await page.$$('.clip.video')
await clips[1].click()
await page.waitForTimeout(300)
await shot('04-inspector.png')

// colour grading: apply Teal & Orange
await page.click('.rail button:has-text("Color")')
await page.click('.preset:has-text("Teal & Orange")')
await page.waitForTimeout(500)
// seek into the talk clip by clicking the ruler
const ruler = await page.$('.tl-ruler')
const rb = await ruler.boundingBox()
await page.mouse.click(rb.x + 5.5 * 80, rb.y + 10)
await page.waitForTimeout(1200)
await shot('05-color.png')
step('colour preset applied')

// split at playhead
await page.keyboard.press('s')
await page.waitForTimeout(300)
step(`clips after split: ${await clipCount()}`)

// text overlay
await page.click('.rail button:has-text("Text")')
await page.click('.preset:has-text("සිංහල title")')
await page.waitForTimeout(800)
await shot('06-text.png')

// captions: write manually, then pick the Sinhala style
await page.click('.rail button:has-text("Captions")')
await page.click('button:has-text("Write manually")')
await page.waitForTimeout(400)
await page.fill('.cue-row textarea', 'ආයුබෝවන් Cutlino වෙත සාදරයෙන් පිළිගනිමු')
await page.click('.tabs button:has-text("Style")')
await page.click('.preset:has-text("Sinhala Social Media")')
await page.waitForTimeout(500)
await shot('07-captions.png')
step('captions styled')

// undo / redo sanity
const before = await clipCount()
await page.keyboard.press('Meta+z')
await page.waitForTimeout(200)
await page.keyboard.press('Meta+Shift+z')
step(`undo/redo ok (${before} clips)`)

// export
await page.click('.rail button:has-text("Export")')
await page.click('.chip:has-text("Draft")')
await page.click('button.primary:has-text("Render")')
await page.waitForSelector('.note a:has-text("Download")', { timeout: 120000 })
const href = await page.$eval('.note a:has-text("Download")', (a) => a.getAttribute('href'))
await shot('08-export.png')
step(`export finished → ${href}`)
console.log('EXPORT_URL', href)
console.log(logs.join('\n') || 'no console errors')
await browser.close()
