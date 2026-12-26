// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useEditor } from '../store/editor'

/** Histogram, luma waveform and vectorscope of the frame as it will be exported. Updates when paused. */
export const Scopes: React.FC = () => {
  const project = useEditor((s) => s.project)!
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const hist = useRef<HTMLCanvasElement>(null), wave = useRef<HTMLCanvasElement>(null), vec = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (playing) return
    let live = true
    const timer = window.setTimeout(async () => {
      try {
        const bmp = await api.tools.scopeFrame(project, playhead)
        if (!live) return
        const src = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!
        src.drawImage(bmp, 0, 0)
        draw(src.getImageData(0, 0, bmp.width, bmp.height), hist.current!, wave.current!, vec.current!)
        setError(null)
      } catch (e) { if (live) setError((e as Error).message) }
    }, 500)
    return () => { live = false; window.clearTimeout(timer) }
  }, [project, playhead, playing])

  return (
    <div className="scopes">
      {error && <div className="note err">{error}</div>}
      <span className="label">Histogram</span><canvas ref={hist} width={256} height={80} />
      <span className="label">Waveform (brightness)</span><canvas ref={wave} width={256} height={100} />
      <span className="label">Vectorscope (colour)</span><canvas ref={vec} width={160} height={160} style={{ width: 160, alignSelf: 'center' }} />
    </div>
  )
}

function draw({ data, width, height }: ImageData, hist: HTMLCanvasElement, wave: HTMLCanvasElement, vec: HTMLCanvasElement) {
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  const w = new Uint32Array(256 * 100), v = new Uint32Array(160 * 160)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    bins[0][r]++; bins[1][g]++; bins[2][b]++
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    w[Math.min(99, Math.round((1 - luma / 255) * 99)) * 256 + Math.floor((x / width) * 256)]++
    const cb = (b - luma) / 1.8556 / 255, cr = (r - luma) / 1.5748 / 255
    v[Math.round(80 - cr * 150) * 160 + Math.round(80 + cb * 150)]++
  }
  const h = hist.getContext('2d')!
  h.clearRect(0, 0, 256, 80)
  h.globalCompositeOperation = 'lighter'
  const top = Math.max(1, ...bins.flatMap((b) => [...b.subarray(2, 254)]))
  ;['#d33', '#2a2', '#36f'].forEach((color, k) => { h.fillStyle = color; bins[k].forEach((n, x) => { const bar = Math.min(80, Math.sqrt(n / top) * 80); h.fillRect(x, 80 - bar, 1, bar) }) })
  const plot = (canvas: HTMLCanvasElement, counts: Uint32Array, color: [number, number, number]) => {
    const c = canvas.getContext('2d')!
    const img = c.createImageData(canvas.width, canvas.height)
    counts.forEach((n, i) => { if (n) img.data.set([...color, Math.min(255, 70 + n * 45)], i * 4) })
    c.putImageData(img, 0, 0)
  }
  plot(wave, w, [120, 255, 160])
  plot(vec, v, [190, 170, 255])
  const c = vec.getContext('2d')!
  c.strokeStyle = 'rgba(255,255,255,.25)'
  c.beginPath(); c.arc(80, 80, 75, 0, Math.PI * 2); c.moveTo(80, 5); c.lineTo(80, 155); c.moveTo(5, 80); c.lineTo(155, 80); c.stroke()
  // the line skin tones usually fall along
  c.strokeStyle = 'rgba(240,136,62,.7)'; c.beginPath(); c.moveTo(80, 80); c.lineTo(80 - 40, 80 - 62); c.stroke()
}
