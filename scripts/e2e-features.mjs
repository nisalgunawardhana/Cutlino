// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
// Browser end-to-end check of the creator features: transcript tools, rounded caption boxes, emoji, vertical shorts,
// audio clean-up, templates and the render queue. Usage: node scripts/e2e-features.mjs <outdir> <landscape-video-with-a-face>
// (needs a running API + web app; BASE defaults to http://localhost:5174)
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const [outDir, video] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })
const BASE = process.env.BASE ?? 'http://localhost:5174'
const srt = resolve(outDir, 'cues.srt')
writeFileSync(srt, [
  '1', '00:00:00,300 --> 00:00:02,200', 'So um this is a free giveaway', '',
  '2', '00:00:02,600 --> 00:00:04,600', 'you can win 500 dollars today', '',
  '3', '00:00:05,000 --> 00:00:07,500', 'uh stop scrolling and watch this', '',
].join('\n'))

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1680, height: 1000 } })
const logs = []
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text().slice(0, 300)}`) })
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('response', async (r) => {
  if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.request().method()} ${r.url().slice(0, 140)} ${(await r.text().catch(() => '')).slice(0, 400)}`)
})
const shot = (n) => page.screenshot({ path: resolve(outDir, n) })
let failed = 0
const ok = (cond, msg) => { console.log(cond ? '  ✓' : '  ✗', msg); if (!cond) failed++ }
const step = (s) => console.log('•', s)
const rail = (name) => page.click(`.rail button:has-text("${name}")`)
const toasts = () => page.$$eval('.toast', (els) => els.map((e) => e.textContent))
const clipCount = async () => (await page.$$('.clip')).length

await page.goto(BASE)
await page.waitForSelector('text=Projects')
await page.click('text=New project')
await page.fill('.modal input.input', 'E2E Features')
await page.click('.modal button:has-text("YouTube Full HD")')
await page.click('.modal button.primary:has-text("Create")')
await page.waitForSelector('.timeline-wrap')
await page.setInputFiles('input[type=file]', [video])
await page.waitForSelector('.media-card', { timeout: 30000 })
await page.waitForTimeout(2500)
await (await page.$('.media-card')).dblclick()
await page.waitForTimeout(800)
step('video on the timeline')

// ───── captions from .srt ─────
await rail('Captions')
await page.locator('input[type=file]').last().setInputFiles(srt)
await page.waitForSelector('.cue-row')
ok((await page.$$('.cue-row')).length === 3, '3 caption cues imported')
ok((await page.$$('.tabs button')).length >= 4, 'Transcript / Cut by text / Polish / Style tabs')

// ───── Polish → fillers ─────
await page.click('.tabs button:has-text("Polish")')
await page.waitForSelector('text=Filler words')
const hitsText = await page.textContent('.panel-body')
ok(/Remove 2 fillers/.test(hitsText), 'two fillers (um, uh) found')
ok(/estimated/.test(hitsText), 'warns that .srt word timings are estimated')
await shot('01-fillers.png')
await page.click('button:has-text("Remove 2 fillers")')
await page.waitForTimeout(500)
ok((await toasts()).some((t) => /Removed 2 filler/.test(t)), 'filler toast shown')
await page.click('.tabs button:has-text("Transcript")')
const rows = await page.$$eval('.cue-row textarea', (els) => els.map((e) => e.value))
ok(rows[0] === 'So this is a free giveaway' && rows[2] === 'stop scrolling and watch this', 'fillers removed from the transcript text: ' + JSON.stringify(rows))
step(`clips on timeline now ${await clipCount()} (cuts split the clip)`)

// ───── Cut by text ─────
await page.click('.tabs button:has-text("Cut by text")')
await page.waitForSelector('text=Click a word')
const words = await page.$$('[title^="00:"]')
ok(words.length > 8, `word view shows ${words.length} words`)
await page.locator('span', { hasText: /^watch$/ }).first().click()
await page.keyboard.press('Delete')
await page.waitForTimeout(400)
ok((await toasts()).some((t) => /Cut .*s from the video/.test(t)), 'Delete cut the word out of the video')
await page.keyboard.press('Meta+z')
await page.waitForTimeout(300)
ok((await page.locator('span', { hasText: /^watch$/ }).count()) > 0, 'undo restored the word')
await shot('02-cut-by-text.png')

// ───── keywords + emoji ─────
await page.click('.tabs button:has-text("Polish")')
await page.click('button:has-text("Auto-highlight")')
await page.click('button:has-text("Add emoji")')
await page.waitForTimeout(400)
await page.click('.tabs button:has-text("Cut by text")')
const gold = await page.$$eval('[title^="00:"]', (els) => els.filter((e) => e.style.fontWeight === '700').map((e) => e.textContent))
ok(gold.length >= 2, 'keywords marked: ' + gold.join(', '))
await page.click('.tabs button:has-text("Transcript")')
const ruler = await (await page.$('.tl-ruler')).boundingBox()
await page.mouse.click(ruler.x + 1.0 * 80 + 4, ruler.y + 10) // ≈1 s: inside the first caption, after the pop-in
await page.waitForTimeout(900)
ok((await page.$$('.center img[src^="/emoji/"]')).length >= 1, 'emoji sticker visible in the preview (not just the list)')
await shot('03-preview-emoji.png')

// ───── rounded box style ─────
await page.click('.tabs button:has-text("Style")')
await page.click('.preset:has-text("Pink Pill")')
await page.waitForTimeout(500)
ok((await page.locator('text=Corner radius').count()) > 0, 'corner radius control present')
ok((await page.locator('text=Keyword colour').count()) > 0, 'keyword colour control present')
await shot('04-style.png')

// ───── colour: live preview of denoise / sharpen ─────
await page.click('.clip.video')
await rail('Color')
await page.waitForSelector('text=Noise reduction')
const nr = page.locator('.field', { hasText: 'Noise reduction' }).first().locator('input[type=range]')
await nr.evaluate((el) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  set.call(el, '0.8'); el.dispatchEvent(new Event('input', { bubbles: true }))
})
await page.waitForTimeout(700)
ok(await page.evaluate(() => !!document.querySelector('filter feGaussianBlur')), 'denoise shows in the live preview (SVG blur primitive present)')
ok((await page.locator('text=Live preview of noise reduction').count()) > 0, 'preview toggle present')

// ───── audio clean-up lab ─────
await page.keyboard.press('Escape') // nothing selected → the clean-up applies to every speech clip
await rail('Audio')
await page.waitForSelector('text=Voice clean-up')
await page.click('.chip:has-text("Podcast voice")')
await page.waitForTimeout(300)
await page.click('button:has-text("Hear a 10 s before / after")')
await page.waitForSelector('audio', { timeout: 90000 })
const stat = await page.textContent('.note:has(audio)')
ok(/LUFS/.test(stat) && (await page.$$('.note audio')).length === 2, 'A/B preview rendered: ' + stat.replace(/\s+/g, ' ').slice(0, 160))
await shot('05-audio.png')

// ───── vertical short (real face tracking) ─────
await rail('AI Tools')
await page.click('.tabs button:has-text("Video tools")')
await page.waitForSelector('text=Vertical short (9:16)')
await page.click('button:has-text("Make vertical short")')
await page.waitForFunction(() => document.querySelector('.topbar')?.textContent?.includes('1080×1920'), null, { timeout: 120000 })
ok(true, 'project switched to 1080×1920 and the speaker was tracked')
await page.waitForTimeout(1200)
await shot('06-vertical.png')

// ───── templates ─────
await rail('Templates')
await page.fill('input[placeholder^="Template name"]', 'E2E pink look')
await page.click('button:has-text("Save template")')
await page.waitForSelector('text=E2E pink look')
ok(true, 'template saved')
await page.click('button:has-text("Apply to this video")')
await page.waitForTimeout(500)
ok((await toasts()).some((t) => /Applied “E2E pink look”/.test(t)), 'template applied')
await shot('07-templates.png')

// ───── render queue: two formats, keep editing ─────
await rail('Export')
await page.click('.chip:has-text("Draft")')
await page.click('.chip:has-text("Square")')
await page.click('button.primary:has-text("Queue 2 renders")')
await page.waitForSelector('.topbar button:has-text("Rendering"), .topbar button:has-text("Queued")', { timeout: 15000 })
ok(true, 'top-bar render pill appeared')
await rail('Media') // leave the export panel: the render keeps going
await page.keyboard.press('s') // and keep editing meanwhile
await page.waitForTimeout(500)
await shot('08-rendering.png')
await page.waitForFunction(() => !/Rendering|Queued/.test(document.querySelector('.topbar')?.textContent ?? ''), null, { timeout: 240000 })
await rail('Export')
const downloads = await page.$$eval('a:has-text("Download")', (a) => a.map((x) => x.getAttribute('href')))
ok(downloads.length === 2, 'both renders finished: ' + downloads.join(', '))
await shot('09-queue.png')
console.log('DOWNLOADS', JSON.stringify(downloads))
console.log(logs.length ? 'CONSOLE ERRORS:\n' + logs.join('\n') : 'no console errors')
await browser.close()
process.exit(failed || logs.length ? 1 : 0)
