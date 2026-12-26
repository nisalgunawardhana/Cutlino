// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { Router } from 'express'
import { z } from 'zod'
import { keyStatus, saveKeys } from '../settings'
import { HttpError } from '../store'
import { wrap } from './core'

export const settings = Router()

// keys are only for this computer: refuse a web page that reaches the server through its own host name
settings.use((req, _res, next) => {
  if (/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return next()
  next(new HttpError(403, 'API keys can only be changed on this computer'))
})
settings.get('/keys', wrap((_req, res) => res.json(keyStatus())))
settings.put('/keys', wrap((req, res) => {
  if (!req.is('application/json')) throw new HttpError(415, 'Send JSON')
  const key = z.string().max(400).regex(/^[\x21-\x7e]*$/, 'A key has no spaces').optional()
  saveKeys(z.object({ GEMINI_API_KEY: key, OPENAI_API_KEY: key }).parse(req.body))
  res.json(keyStatus())
}))
