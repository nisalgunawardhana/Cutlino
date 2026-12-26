// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { replyJSON } from '../server/ai/agents'
import { applyEdits } from '../shared/applyEdits'
import { parseCommands } from '../shared/commands'
import { emptyProject } from '../shared/types'

describe('AI chat', () => {
  it('reads JSON inside a code fence, and keeps a plain answer as a message', () => {
    expect(replyJSON('```json\n{"message":"ok","commands":[]}\n```')).toEqual({ message: 'ok', commands: [] })
    expect(replyJSON('I cannot do that.')).toEqual({ message: 'I cannot do that.', commands: [] })
    expect(replyJSON('  ')).toBeNull()
  })

  it('applies edits from outside and leaves job commands for the editor', () => {
    const p = emptyProject('t')
    const { commands } = parseCommands([{ action: 'add_text', content: 'Hello', start: 0, duration: 2 }, { action: 'generate_captions' }, { action: 'delete', target: 'nope' }])
    const out = applyEdits(p, commands, {})
    expect(out.applied).toBe(1)
    expect(out.project.clips.map((c) => c.text?.content)).toEqual(['Hello'])
    expect(out.needsEditor).toEqual(['generate_captions'])
    expect(out.errors).toHaveLength(1)
  })
})

describe('audio clean-up ticks', () => {
  it('each tick reaches the rendered sound, and none is added when off', async () => {
    const { planRender } = await import('../server/render/build')
    const { exportPresetFor } = await import('../shared/formats')
    const p = emptyProject('a')
    p.mediaIds = ['med1']
    const media = { id: 'med1', name: 'v.wav', kind: 'audio', hasAudio: true, duration: 4, file: 'v.wav' } as any
    const clip = { action: 'add_media_clip', mediaId: 'med1', start: 0 }
    const withClip = applyEdits(p, parseCommands([clip]).commands, { med1: media }).project
    const graph = (on: boolean) => {
      const q = { ...withClip, clips: withClip.clips.map((c) => ({ ...c, audio: { ...c.audio, deHum: on, lowCut: on, gate: on, deClick: on, deEss: on } })) }
      return planRender(q, exportPresetFor('youtube-hd'), mkdtempSync(join(tmpdir(), 'vs-')), () => media, undefined, { audioOnly: true }).filterGraph
    }
    for (const f of ['bandreject=f=50', 'highpass=f=110', 'agate=', 'adeclick', 'deesser=']) { expect(graph(true)).toContain(f); expect(graph(false)).not.toContain(f) }
  })
})
