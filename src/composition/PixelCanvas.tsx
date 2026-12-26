// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import React, { useCallback, useEffect, useRef } from 'react'
import { chromaMath, hslLut, spillMatrix, LUT_SIZE } from '@shared/effects'
import type { Chroma, ColorGrade } from '@shared/types'

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`
// same steps, in the same order, as the export: key and spill, then the per-colour lookup table
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D img; uniform sampler3D lut; uniform bool useLut, useKey, spill;
uniform vec3 row; uniform float zero, soft; uniform mat3 spillM;
in vec2 uv; out vec4 o;
void main() {
  vec4 c = texture(img, uv);
  if (useKey) {
    float a = clamp((min(1., c.a + dot(row, c.rgb)) - zero) / soft, 0., 1.);
    if (spill) c.rgb = min(c.rgb, spillM * c.rgb);
    c.a = a;
  }
  if (useLut) c.rgb = texture(lut, c.rgb * ${((LUT_SIZE - 1) / LUT_SIZE).toFixed(6)} + ${(0.5 / LUT_SIZE).toFixed(6)}).rgb;
  o = vec4(c.rgb * c.a, c.a);
}`

interface Gl { gl: WebGL2RenderingContext; prog: WebGLProgram; img: WebGLTexture; lut: WebGLTexture }
function setup(canvas: HTMLCanvasElement): Gl | null {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true })
  if (!gl) return null
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s)
  }
  gl.linkProgram(prog); gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const p = gl.getAttribLocation(prog, 'p')
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
  const tex = (unit: number, target: number) => {
    const t = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v)
    return t
  }
  const img = tex(0, gl.TEXTURE_2D), lut = tex(1, gl.TEXTURE_3D)
  gl.uniform1i(gl.getUniformLocation(prog, 'img'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'lut'), 1)
  return { gl, prog, img, lut }
}

/** Draws frames of a video or image with green-screen keying and/or HSL correction. Call `draw` with each frame. */
export function usePixelCanvas(chroma: Chroma | null | undefined, grade: ColorGrade, hsl: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef<Gl | null>(null)
  const last = useRef<CanvasImageSource | null>(null)
  const key = JSON.stringify([chroma, hsl ? grade.hsl : 0])

  const paint = useCallback(() => {
    const s = state.current, src = last.current as (HTMLVideoElement & HTMLImageElement & ImageBitmap) | null, el = canvas.current
    if (!s || !src || !el) return
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height
    if (!w || !h) return
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; s.gl.viewport(0, 0, w, h) }
    s.gl.activeTexture(s.gl.TEXTURE0); s.gl.bindTexture(s.gl.TEXTURE_2D, s.img)
    s.gl.texImage2D(s.gl.TEXTURE_2D, 0, s.gl.RGBA, s.gl.RGBA, s.gl.UNSIGNED_BYTE, src as TexImageSource)
    s.gl.drawArrays(s.gl.TRIANGLES, 0, 3)
  }, [])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const s = (state.current ??= setup(el))
    if (!s) return
    const { gl, prog } = s
    const u = (n: string) => gl.getUniformLocation(prog, n)
    gl.uniform1i(u('useKey'), chroma ? 1 : 0)
    if (chroma) {
      const m = chromaMath(chroma), sm = spillMatrix(chroma)
      gl.uniform3f(u('row'), m.row[0], m.row[1], m.row[2]); gl.uniform1f(u('zero'), m.zero); gl.uniform1f(u('soft'), m.soft)
      gl.uniform1i(u('spill'), chroma.spill ? 1 : 0)
      gl.uniformMatrix3fv(u('spillM'), false, [sm[0], sm[3], sm[6], sm[1], sm[4], sm[7], sm[2], sm[5], sm[8]])
    }
    gl.uniform1i(u('useLut'), hsl ? 1 : 0)
    if (hsl) {
      const table = hslLut(grade)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, s.lut)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGB, gl.FLOAT, table)
    }
    paint() // settings changed while paused
  }, [key]) // eslint-disable-line

  const draw = useCallback((frame: CanvasImageSource) => { last.current = frame; paint() }, [paint])
  return { canvas, draw }
}
