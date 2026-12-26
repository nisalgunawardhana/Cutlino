// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useRef, useState } from 'react'
import type { Clip, MediaAsset } from '@shared/types'
import { api } from '../api'

interface Peaks { perSec: number; data: Uint8Array }
const cache = new Map<string, Promise<Peaks>>()
/** one canvas per this many pixels: browsers refuse very wide ones */
const TILE = 2000

function load(id: string) {
  let p = cache.get(id)
  if (!p) {
    p = api.tools.peaks(id).then((r) => ({ perSec: r.perSec, data: Uint8Array.from(atob(r.data), (ch) => ch.charCodeAt(0)) }))
    cache.set(id, p)
    p.catch(() => cache.delete(id))
  }
  return p
}

/** The sound of a clip drawn along it. Bar height follows the clip's volume and fades. */
export const Waveform: React.FC<{ clip: Clip; media: MediaAsset; pps: number; width: number; height: number }> = React.memo(({ clip: c, media, pps, width, height }) => {
  const [peaks, setPeaks] = useState<Peaks | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    load(media.id).then((p) => live && setPeaks(p)).catch(() => live && setFailed(true))
    return () => { live = false }
  }, [media.id])
  // the picture made at import stands in if the detailed data cannot be read
  if (!peaks) {
    return failed && media.waveformUrl
      ? <div className="wave" style={{ height, backgroundImage: `url(${media.waveformUrl})`, backgroundSize: `${(media.duration / c.speed) * pps}px 100%`, backgroundPosition: `${-(c.in / c.speed) * pps}px center` }} />
      : <div className="wave" style={{ height }} />
  }
  return (
    <div className="wave" style={{ height }}>
      {Array.from({ length: Math.ceil(width / TILE) }, (_, i) => (
        <Tile key={i} peaks={peaks} left={i * TILE} width={Math.ceil(Math.min(TILE, width - i * TILE))} height={height} pps={pps}
          inAt={c.in} speed={c.speed} duration={c.duration} volume={c.audio.volume} fadeIn={c.audio.fadeIn} fadeOut={c.audio.fadeOut} />
      ))}
    </div>
  )
})

const Tile: React.FC<{ peaks: Peaks; left: number; width: number; height: number; pps: number; inAt: number; speed: number; duration: number; volume: number; fadeIn: number; fadeOut: number }> = React.memo((p) => {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const g = ref.current?.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, p.width, p.height)
    g.fillStyle = '#7ff0c4'
    const { data, perSec } = p.peaks
    const STEP = 3 // a 2px bar and a 1px gap
    for (let x = 0; x < p.width; x += STEP) {
      const t = (p.left + x) / p.pps
      const from = Math.floor((p.inAt + t * p.speed) * perSec)
      const to = Math.max(from + 1, Math.floor((p.inAt + ((p.left + x + STEP) / p.pps) * p.speed) * perSec))
      let top = 0
      for (let k = from; k < to && k < data.length; k++) if (data[k] > top) top = data[k]
      const fade = Math.min(1, p.fadeIn ? t / p.fadeIn : 1, p.fadeOut ? (p.duration - t) / p.fadeOut : 1)
      // the square root lifts quiet speech so it can still be seen
      const h = Math.max(1, Math.min(p.height, Math.sqrt(top / 255) * p.height * p.volume * Math.max(0, fade)))
      g.fillRect(x, p.height - h, 2, h)
    }
  })
  return <canvas ref={ref} width={p.width} height={p.height} style={{ left: p.left }} />
})
