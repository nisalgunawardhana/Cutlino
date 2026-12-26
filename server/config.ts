// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { CORES, MEMORY_GB } from './system'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = resolve(process.env.VIRELLO_DATA_DIR ?? resolve(ROOT, 'data'))
export const FONTS_DIR = resolve(ROOT, 'fonts')
export const MODELS_DIR = resolve(ROOT, 'models')
export const TMP_DIR = resolve(DATA_DIR, 'tmp')
export const PORT = Number(process.env.PORT ?? 8787)

export const LIMITS = {
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 4096) * 1024 * 1024,
  maxMediaPerProject: 200,
  maxExportPixels: 3840 * 2160,
  maxConcurrentJobs: Number(process.env.MAX_CONCURRENT_JOBS ?? (MEMORY_GB < 12 || CORES < 6 ? 1 : 2)),
  maxConcurrentExports: Number(process.env.MAX_CONCURRENT_EXPORTS ?? 1),
  maxBackgroundRemovalSeconds: Number(process.env.MAX_BGREMOVE_SECONDS ?? 600),
  maxTranscribeSeconds: Number(process.env.MAX_TRANSCRIBE_SECONDS ?? 3600),
}

export const ALLOWED_EXT: Record<string, 'video' | 'audio' | 'image' | 'lut'> = {
  '.mp4': 'video', '.mov': 'video', '.m4v': 'video', '.webm': 'video', '.mkv': 'video', '.avi': 'video', '.mts': 'video', '.m2ts': 'video', '.3gp': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.aac': 'audio', '.ogg': 'audio', '.opus': 'audio', '.flac': 'audio',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.gif': 'image',
  '.cube': 'lut',
}

export const env = {
  geminiKey: () => process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '',
  geminiModel: () => process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
  geminiImageModel: () => process.env.GEMINI_IMAGE_MODEL ?? 'gemini-3.1-flash-image',
  openaiKey: () => process.env.OPENAI_API_KEY ?? '',
  openaiBase: () => process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
  whisperModel: () => process.env.WHISPER_MODEL ?? 'whisper-1',
  whisperCppBin: () => process.env.WHISPER_CPP_BIN ?? '',
  whisperCppModel: () => process.env.WHISPER_CPP_MODEL ?? '',
  apiToken: () => process.env.VIRELLO_API_TOKEN ?? '',
}

for (const d of [DATA_DIR, TMP_DIR, resolve(DATA_DIR, 'projects'), resolve(DATA_DIR, 'media'), resolve(DATA_DIR, 'exports')]) mkdirSync(d, { recursive: true })
