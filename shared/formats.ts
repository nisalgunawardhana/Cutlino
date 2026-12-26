// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import type { ExportOptions } from './types'

export interface Platform {
  id: string
  label: string
  width: number
  height: number
  fps: number
  aspect: string
  note: string
  maxDuration?: number
}

export const PLATFORMS: Platform[] = [
  { id: 'tiktok', label: 'TikTok', width: 1080, height: 1920, fps: 30, aspect: '9:16', note: 'Vertical, up to 10 min', maxDuration: 600 },
  { id: 'reels', label: 'Instagram Reels', width: 1080, height: 1920, fps: 30, aspect: '9:16', note: 'Vertical, up to 90 s', maxDuration: 90 },
  { id: 'shorts', label: 'YouTube Shorts', width: 1080, height: 1920, fps: 30, aspect: '9:16', note: 'Vertical, up to 60 s', maxDuration: 60 },
  { id: 'youtube-hd', label: 'YouTube Full HD', width: 1920, height: 1080, fps: 30, aspect: '16:9', note: 'Landscape 1080p' },
  { id: 'youtube-4k', label: 'YouTube 4K', width: 3840, height: 2160, fps: 30, aspect: '16:9', note: 'Landscape 2160p' },
  { id: 'square', label: 'Square', width: 1080, height: 1080, fps: 30, aspect: '1:1', note: 'Feed posts' },
  { id: 'portrait', label: 'Portrait 4:5', width: 1080, height: 1350, fps: 30, aspect: '4:5', note: 'Instagram / Facebook feed' },
  { id: 'landscape', label: 'Landscape 16:9', width: 1920, height: 1080, fps: 30, aspect: '16:9', note: 'General landscape' },
]

export const platformById = (id: string | null | undefined) => PLATFORMS.find((p) => p.id === id)

export function exportPresetFor(platformId: string): ExportOptions {
  const p = platformById(platformId) ?? PLATFORMS[3]
  const is4k = p.width >= 3840
  return {
    preset: p.id,
    width: p.width,
    height: p.height,
    fps: p.fps,
    codec: 'h264',
    container: 'mp4',
    videoBitrate: is4k ? 35000 : 0,
    crf: 20,
    audioBitrate: 192,
    burnCaptions: true,
    range: null,
  }
}

export function suggestPlatformForDuration(seconds: number, aspectHint: 'portrait' | 'landscape' | 'square'): string {
  if (aspectHint === 'portrait') return seconds <= 60 ? 'shorts' : seconds <= 90 ? 'reels' : 'tiktok'
  if (aspectHint === 'square') return 'square'
  return 'youtube-hd'
}
