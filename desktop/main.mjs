// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/** The desktop app: starts the editor's own server in a helper process and shows it in a window. */
import { app, BrowserWindow, desktopCapturer, dialog, session, shell, utilityProcess } from 'electron'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fullPath } from './path.mjs'
import { keySecret } from './secret.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
/** A port of its own, so it does not clash with `npm run dev`, and stays the same for MCP clients. */
const PREFERRED_PORT = 47821
let server, win, quitting = false

const free = (port) => new Promise((res) => {
  const s = createServer().once('error', () => res(null)).listen(port, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => res(p)) })
})

async function startServer() {
  const data = join(app.getPath('userData'), 'data')
  mkdirSync(data, { recursive: true })
  const log = join(app.getPath('userData'), 'server.log')
  writeFileSync(log, '')
  const port = (await free(PREFERRED_PORT)) ?? (await free(0))
  server = utilityProcess.fork(join(root, 'dist-server', 'server.mjs'), [], {
    stdio: 'pipe', serviceName: 'Cutlino server',
    env: { ...process.env, PATH: await fullPath(), PORT: String(port), VIRELLO_DATA_DIR: data, VIRELLO_DESKTOP_EXE: process.execPath, VIRELLO_KEY_SECRET: keySecret(app.getPath('userData')) },
  })
  for (const stream of [server.stdout, server.stderr]) stream?.on('data', (d) => appendFileSync(log, d))
  let dead = false
  server.once('exit', () => { dead = true; if (!quitting && win) { dialog.showErrorBox('Cutlino', `The editor stopped working. Details are in:\n${log}`); app.quit() } })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 300 && !dead; i++) {
    try { if ((await fetch(`${url}/api/health`)).ok) return url } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`The editor could not start. Details are in:\n${log}`)
}

function openWindow(url) {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 1100, minHeight: 700, backgroundColor: '#000000', autoHideMenuBar: true, title: 'Cutlino' })
  // links to other sites (sign-in pages, API key pages) open in the normal browser
  win.webContents.setWindowOpenHandler(({ url: target }) => { if (target.startsWith('https://')) void shell.openExternal(target); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, target) => { if (!target.startsWith(url)) e.preventDefault() })
  // the page holds the close while a change is still saving: give the save a moment, then close
  win.webContents.on('will-prevent-unload', () => { setTimeout(() => { if (win && !win.isDestroyed()) win.destroy(); if (quitting) app.quit() }, 1500) })
  win.on('closed', () => { win = null })
  void win.loadURL(url)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  let url
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => server?.kill())
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('activate', () => { if (!win && url) openWindow(url) })
  app.whenReady().then(async () => {
    // microphone (voiceover), screen recording and copy buttons, for our own page only
    session.defaultSession.setPermissionRequestHandler((wc, _permission, allow) => allow(!!url && wc.getURL().startsWith(url)))
    session.defaultSession.setDisplayMediaRequestHandler((_req, done) => { desktopCapturer.getSources({ types: ['screen'] }).then(([screen]) => done({ video: screen })).catch(() => done({})) }, { useSystemPicker: true })
    try { url = await startServer(); openWindow(url) }
    catch (e) { dialog.showErrorBox('Cutlino', e.message); app.quit() }
  })
}
