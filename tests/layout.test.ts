// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { syncLayouts } from '../shared/layout'
import { frameGeometry, paintFrame, FRAME_STYLES } from '../shared/frame'
import { emptyProject, newClip, ProjectSchema, type Clip, type MediaAsset, type Project } from '../shared/types'

const media = { m: { id: 'm', width: 1920, height: 1080 } as MediaAsset }
const clip = (id: string, trackId: string, start: number, duration: number): Clip => ({ ...newClip({ trackId, type: 'video', name: id, start, duration }), id, mediaId: 'm' })
const project = (): Project => ({ ...emptyProject('t'), clips: [clip('main', 'v1', 0, 10), clip('item', 'v2', 3, 4)] })
const main = (p: Project) => p.clips.filter((c) => c.trackId === 'v1').sort((a, b) => a.start - b.start)

describe('screen layouts', () => {
  it('splits the main video only while the item is on screen, and each gets one half', () => {
    const p = applyCommand(project(), { action: 'set_layout', target: 'item', layout: 'split-left' }, { media })
    expect(main(p).map((c) => [c.start, c.duration, !!c.layout])).toEqual([[0, 3, false], [3, 4, true], [7, 3, false]])
    const m = main(p)[1].transform, item = p.clips.find((c) => c.id === 'item')!.transform
    expect([item.x, m.x]).toEqual([-0.25, 0.25])
    expect(m.crop.l).toBeCloseTo(0.25, 5)
    expect(m.scale).toBeCloseTo(1, 5)
    expect(item.scale).toBeCloseTo(0.5, 5)
    expect(ProjectSchema.parse(p).clips.find((c) => c.id === 'item')!.layout?.kind).toBe('split-left')
  })

  it('follows the item when it moves and restores the main video when it is deleted', () => {
    let p = applyCommand(project(), { action: 'set_layout', target: 'item', layout: 'split-top' }, { media })
    p = syncLayouts({ ...p, clips: p.clips.map((c) => (c.id === 'item' ? { ...c, start: 8, duration: 2 } : c)) }, media)
    expect(main(p).filter((c) => c.layout).map((c) => [c.start, c.duration])).toEqual([[8, 2]])
    p = syncLayouts(applyCommand(p, { action: 'delete', target: 'item' }), media)
    expect(p.clips.every((c) => !c.layout && c.transform.scale === 1 && c.transform.y === 0)).toBe(true)
  })

  it('refuses to lay out the main video itself', () => {
    expect(() => applyCommand(project(), { action: 'set_layout', target: 'main', layout: 'full' }, { media })).toThrow(/above the main video/)
  })

  it('paints frames with a transparent corner and an opaque bezel', () => {
    // 'glow' is light laid over the picture, so it has no bezel: see the next test
    for (const style of FRAME_STYLES.filter((s) => s !== 'glow')) {
      const { geo, rgba } = paintFrame(style, 640, 360)
      expect(geo).toEqual(frameGeometry(style, 640, 360))
      expect(rgba.length).toBe(geo.width * geo.height * 4)
      expect(rgba[3]).toBe(0)
      expect(rgba[(Math.floor(geo.height / 2) * geo.width) * 4 + 3]).toBe(255)
    }
  })

  it('paints the glow on the edges only', () => {
    const { geo, rgba } = paintFrame('glow', 640, 360)
    expect([geo.width, geo.height, geo.over]).toEqual([640, 360, true])
    expect(rgba[(180 * 640) * 4 + 3]).toBeGreaterThan(200)
    expect(rgba[(180 * 640 + 320) * 4 + 3]).toBe(0)
  })
})
