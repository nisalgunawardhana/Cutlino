// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Timeline interactions + playback + background-removal studio, driven through the real UI.
// Usage: node scripts/e2e2.mjs <outdir> <talking-head.mp4>
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const [outDir, file] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1680, height: 1000 } })
const logs = []
page.on('console', (m) => { if (['error'].includes(m.type())) logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
const shot = (n) => page.screenshot({ path: resolve(outDir, n) })
const num = async (label) => parseFloat(await page.$eval(`.field:has(.label:text-is("${label}")) input.input`, (i) => i.value))
let fails = 0
const check = (name, ok, extra = '') => { console.log(ok ? '✓' : '✗', name, extra); if (!ok) fails++ }

await page.goto('http://localhost:5173')
await page.click('text=New project')
await page.fill('.modal input.input', 'Interaction test')
await page.click('.modal button:has-text("YouTube Full HD")')
await page.click('.modal button.primary:has-text("Create")')
await page.waitForSelector('.timeline-wrap')
await page.setInputFiles('input[type=file]', [file])
await page.waitForSelector('.media-card')
await page.waitForTimeout(2500)
await page.locator('.media-card', { hasText: 'talk.mp4' }).first().dblclick()
await page.waitForSelector('.clip.video')
const clip = page.locator('.clip.video').first()
await clip.click()
await page.waitForTimeout(200)

// ── drag the clip 100px to the right (≈1.25 s at 80 px/s) ──
const start0 = await num('Start')
const box = await clip.boundingBox()
await page.mouse.move(box.x + box.width / 2, box.y + 20)
await page.mouse.down()
await page.mouse.move(box.x + box.width / 2 + 60, box.y + 20, { steps: 4 })
await page.mouse.move(box.x + box.width / 2 + 160, box.y + 20, { steps: 6 })
await page.mouse.up()
await page.waitForTimeout(200)
const start1 = await num('Start')
check('drag moves clip', start1 > start0 + 0.8, `(start ${start0} → ${start1.toFixed(2)})`)

// ── trim the right edge by 80px (≈1 s) ──
const dur0 = await num('Duration')
const b2 = await clip.boundingBox()
await page.mouse.move(b2.x + b2.width - 3, b2.y + 20)
await page.mouse.down()
await page.mouse.move(b2.x + b2.width - 43, b2.y + 20, { steps: 5 })
await page.mouse.move(b2.x + b2.width - 83, b2.y + 20, { steps: 5 })
await page.mouse.up()
await page.waitForTimeout(200)
const dur1 = await num('Duration')
check('trim handle shortens clip', dur1 < dur0 - 0.6, `(dur ${dur0} → ${dur1.toFixed(2)})`)

// ── undo restores, redo reapplies ──
await page.keyboard.press('Meta+z'); await page.waitForTimeout(150)
check('undo restores trim', Math.abs((await num('Duration')) - dur0) < 0.05)
await page.keyboard.press('Meta+Shift+z'); await page.waitForTimeout(150)
check('redo re-applies trim', Math.abs((await num('Duration')) - dur1) < 0.05)

// ── playback ──
await page.keyboard.press('Home')
await page.keyboard.press('Space')
await page.waitForTimeout(1800)
const tc = await page.$eval('.transport .tc', (e) => e.textContent)
await page.keyboard.press('Space')
check('playback advances the playhead', tc !== '00:00:00', `(${tc})`)

// ── preview grade really changes pixels ──
const rb = await (await page.$('.tl-ruler')).boundingBox()
await page.mouse.click(rb.x + 3.5 * 80, rb.y + 10); await page.waitForTimeout(900)
const frame = page.locator('.preview-frame')
const plain = await frame.screenshot()
await page.click('.rail button:has-text("Color")')
await page.click('.preset:has-text("Moody Dark")')
await page.waitForTimeout(700)
const graded = await frame.screenshot()
check('colour grade alters preview pixels', Buffer.compare(plain, graded) !== 0)
await shot('10-graded.png')
await page.click('.preset:has-text("Moody Dark")') // keep it; reset below
await page.click('button:has-text("Reset")')

// ── background removal studio (real model run) ──
await page.mouse.click(rb.x + 3.5 * 80, rb.y + 10)
await page.click('.rail button:has-text("AI Tools")')
await page.click('.tabs button:has-text("Video tools")')
await page.click('button:has-text("Gradient")')
await page.click('button:has-text("Apply background")')
await page.waitForSelector('.toast:has-text("Background replaced")', { timeout: 180000 })
await page.waitForTimeout(2500)
await page.mouse.click(rb.x + 3.5 * 80, rb.y + 10); await page.waitForTimeout(1500)
await shot('11-bgremoved.png')
const nClips = await page.$$eval('.clip', (e) => e.length)
check('background replaced adds a layer under the subject', nClips >= 2, `(${nClips} clips)`)

console.log(logs.join('\n') || 'no console errors')
await browser.close()
process.exit(fails ? 1 : 0)
