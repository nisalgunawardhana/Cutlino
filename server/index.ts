// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import express from 'express'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { DATA_DIR, FONTS_DIR, PORT, ROOT, env } from './config'
import { core, errorHandler } from './routes/core'
import { ai } from './routes/ai'
import { tools } from './routes/tools'
import { audio, PREVIEW_DIR } from './routes/audio'
import { exportsStore } from './store'
import { loadSettings } from './settings'
import { settings } from './routes/settings'

loadSettings() // API keys typed into the app

// renders that were running when the server stopped can never finish — say so instead of showing them as “running” forever
for (const r of exportsStore.list()) if (r.status === 'running' || r.status === 'queued') exportsStore.upsert({ ...r, status: 'error', error: 'Interrupted — the server was restarted while this was rendering. Render it again.' })

const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '25mb' }))

// Optional bearer-token guard (set VIRELLO_API_TOKEN when exposing the server beyond localhost).
app.use((req, res, next) => {
  const token = env.apiToken()
  if (!token) return next()
  const given = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? (req.query.token as string | undefined)
  if (given === token) return next()
  res.status(401).json({ error: 'Unauthorized' })
})

app.use('/api', core)
app.use('/api/settings', settings)
app.use('/api/ai', ai)
app.use('/api/tools', tools)
app.use('/api/audio', audio)
app.use('/files/media', express.static(resolve(DATA_DIR, 'media'), { acceptRanges: true, maxAge: '1h', index: false, dotfiles: 'deny' }))
app.use('/files/previews', express.static(PREVIEW_DIR, { acceptRanges: true, index: false, dotfiles: 'deny' }))
app.use('/files/exports', express.static(resolve(DATA_DIR, 'exports'), { acceptRanges: true, index: false, dotfiles: 'deny', setHeaders: (res) => res.setHeader('Content-Disposition', 'attachment') }))
app.use('/fonts', express.static(FONTS_DIR, { maxAge: '7d' }))
app.use('/emoji', express.static(resolve(ROOT, 'assets', 'emoji'), { maxAge: '30d', index: false, dotfiles: 'deny' }))
app.use('/api', errorHandler)

const dist = resolve(ROOT, 'dist')
if (existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^\/(?!api|files|fonts|emoji).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')))
}

app.listen(PORT, '127.0.0.1', () => console.log(`Cutlino API → http://127.0.0.1:${PORT}`))
