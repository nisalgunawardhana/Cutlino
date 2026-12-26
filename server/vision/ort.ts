// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import * as ort from 'onnxruntime-node'
import { MODELS_DIR } from '../config'
import { HttpError } from '../store'
import { threads } from '../system'

const sessions = new Map<string, Promise<ort.InferenceSession>>()

/** Lazily load an ONNX model. Prefers CoreML (Apple GPU/ANE) when present, falls back to CPU. */
export function getSession(file: string): Promise<ort.InferenceSession> {
  let s = sessions.get(file)
  if (!s) {
    const path = resolve(MODELS_DIR, file)
    if (!existsSync(path)) throw new HttpError(503, `Model ${file} is not installed. Run \`npm run setup\` to download it.`)
    const make = async () => {
      const providers = (process.env.VIRELLO_ORT_PROVIDERS ?? 'cpu').split(',')
      return ort.InferenceSession.create(path, { executionProviders: providers as never, graphOptimizationLevel: 'all', intraOpNumThreads: threads() })
    }
    s = make()
    s.catch(() => sessions.delete(file))
    sessions.set(file, s)
  }
  return s
}
export { ort }
export const modelAvailable = (file: string) => existsSync(resolve(MODELS_DIR, file))
