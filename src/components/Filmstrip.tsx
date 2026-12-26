// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'
import type { Clip, MediaAsset } from '@shared/types'
import { api } from '../api'

type Strip = Awaited<ReturnType<typeof api.tools.filmstrip>>
const cache = new Map<string, Promise<Strip>>()

/** Thumbnails along a video clip, each showing the moment of footage at that position. */
export const Filmstrip: React.FC<{ clip: Clip; media: MediaAsset; pps: number; width: number; height: number }> = React.memo(({ clip: c, media, pps, width, height }) => {
  const [strip, setStrip] = useState<Strip | null>(null)
  useEffect(() => {
    let live = true
    let p = cache.get(media.id)
    if (!p) { cache.set(media.id, (p = api.tools.filmstrip(media.id))); p.catch(() => cache.delete(media.id)) }
    p.then((s) => live && setStrip(s)).catch(() => {})
    return () => { live = false }
  }, [media.id])
  if (!strip) return null
  const w = Math.max(8, Math.round((strip.tileWidth / strip.tileHeight) * height))
  const count = Math.min(150, Math.ceil(width / w))
  return (
    <div className="film">
      {Array.from({ length: count }, (_, i) => {
        const at = c.in + ((i * w) / pps) * c.speed
        const tile = Math.max(0, Math.min(strip.tiles - 1, Math.floor((at / Math.max(0.1, media.duration)) * strip.tiles)))
        return <i key={i} style={{ width: w, backgroundImage: `url(${strip.url})`, backgroundSize: `${strip.tiles * w}px 100%`, backgroundPosition: `${-tile * w}px 0` }} />
      })}
    </div>
  )
})
