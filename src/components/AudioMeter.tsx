// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useState } from 'react'

let ctx: AudioContext | null = null
const taps = new WeakMap<HTMLMediaElement, AnalyserNode | null>()

/** Listens to a copy of the element's sound, so playback itself is not rerouted. */
function tap(el: HTMLMediaElement): AnalyserNode | null {
  let node = taps.get(el)
  if (node !== undefined) return node
  const capture = (el as HTMLMediaElement & { captureStream?: () => MediaStream }).captureStream
  if (!capture) return null
  try {
    ctx ??= new AudioContext()
    const stream = capture.call(el)
    if (!stream.getAudioTracks().length) return null
    node = ctx.createAnalyser()
    node.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(node)
  } catch { node = null }
  taps.set(el, node)
  return node
}

export const AudioMeter: React.FC = () => {
  const [db, setDb] = useState(-60)
  useEffect(() => {
    const data = new Float32Array(1024)
    const timer = window.setInterval(() => {
      let power = 0
      for (const el of document.querySelectorAll<HTMLMediaElement>('audio, video')) {
        if (el.paused || el.muted || !el.volume) continue
        const node = tap(el)
        if (!node) continue
        void ctx?.resume()
        node.getFloatTimeDomainData(data)
        let peak = 0
        for (const v of data) peak = Math.max(peak, Math.abs(v))
        power += (peak * el.volume) ** 2
      }
      const next = power ? Math.max(-60, 10 * Math.log10(power)) : -60
      setDb((cur) => Math.max(next, cur - 3)) // fall back slowly, as meters do
    }, 80)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <div>
      <div className="meter"><i style={{ width: `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%` }} /></div>
      <div className="faint" style={{ fontSize: 11 }}>{db <= -59.5 ? 'Press play to see the level' : `${db.toFixed(0)} dB${db > -1 ? ' — too loud' : ''}`} · preview level, approximate</div>
    </div>
  )
}
