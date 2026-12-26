// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { GoogleGenAI, type Schema } from '@google/genai'
import { env } from '../config'
import { HttpError } from '../store'

let client: GoogleGenAI | null = null
let clientKey = ''
export function gemini(): GoogleGenAI {
  const key = env.geminiKey()
  if (!key) throw new HttpError(503, 'Gemini is not configured. Add your Gemini API key in Settings.')
  if (!client || clientKey !== key) { client = new GoogleGenAI({ apiKey: key }); clientKey = key }
  return client
}

async function withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal, tries = 5): Promise<T> {
  let err: unknown
  for (let i = 0; i < tries; i++) {
    if (signal?.aborted) throw new Error('cancelled')
    try { return await fn() } catch (e) {
      err = e
      const msg = e instanceof Error ? e.message : String(e)
      const retryable = !/quota|billing/i.test(msg) && /\b(429|500|502|503|504)\b|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|fetch failed|ECONNRESET/i.test(msg)
      if (!retryable || i === tries - 1) break
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i))
    }
  }
  throw new HttpError(502, `Gemini request failed: ${(err instanceof Error ? err.message : String(err)).slice(0, 300)}`)
}

export interface InlinePart { mimeType: string; data: Buffer }

/** Ask Gemini for strictly-typed JSON. Output is parsed, never executed. */
export async function geminiJSON<T = unknown>(opts: { system?: string; prompt: string; parts?: InlinePart[]; schema?: Schema; temperature?: number; signal?: AbortSignal; model?: string }): Promise<T> {
  const ai = gemini()
  const res = await withRetry(() => ai.models.generateContent({
    model: opts.model ?? env.geminiModel(),
    contents: [{ role: 'user', parts: [...(opts.parts ?? []).map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.data.toString('base64') } })), { text: opts.prompt }] }],
    config: { systemInstruction: opts.system, responseMimeType: 'application/json', ...(opts.schema ? { responseSchema: opts.schema } : {}), temperature: opts.temperature ?? 0.2, abortSignal: opts.signal },
  }), opts.signal)
  const text = res.text ?? ''
  try { return JSON.parse(text) as T } catch {
    const m = text.match(/[\[{][\s\S]*[\]}]/)
    if (m) { try { return JSON.parse(m[0]) as T } catch { /* fallthrough */ } }
    throw new HttpError(502, 'Gemini returned a response that was not valid JSON')
  }
}

export async function geminiImage(prompt: string, signal?: AbortSignal): Promise<{ data: Buffer; mime: string }> {
  const ai = gemini()
  const res = await withRetry(() => ai.models.generateContent({
    model: env.geminiImageModel(),
    contents: prompt,
    config: { responseModalities: ['IMAGE', 'TEXT'], abortSignal: signal },
  }), signal)
  for (const c of res.candidates ?? []) for (const p of c.content?.parts ?? []) {
    if (p.inlineData?.data) return { data: Buffer.from(p.inlineData.data, 'base64'), mime: p.inlineData.mimeType ?? 'image/png' }
  }
  throw new HttpError(502, `The image model returned no image${res.text ? `: ${res.text.slice(0, 160)}` : ''}`)
}
