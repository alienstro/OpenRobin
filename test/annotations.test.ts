import { describe, expect, it } from 'vitest'
import {
  DOODLE_GRACE_MS,
  resolveTag,
  speechTiedIds,
  type ScreenInfo
} from '../src/shared/annotations'
import { parseTag, type ShapeTag } from '../src/shared/tags'

// Screen 1: 2560x1600 physical at scale 1.25 -> 2048x1280 logical, sent as 1568x980.
// Screen 2: 1920x1080 at scale 1, sent as is.
const screens: ScreenInfo[] = [
  {
    index: 1,
    displayId: 10,
    sent: { width: 1568, height: 980 },
    display: { width: 2048, height: 1280 }
  },
  {
    index: 2,
    displayId: 20,
    sent: { width: 1568, height: 882 },
    display: { width: 1920, height: 1080 }
  }
]
const tag = (name: Parameters<typeof parseTag>[0], body: string) => {
  const t = parseTag(name, body)
  if (!t || !['point', 'ring', 'box', 'arrow', 'line', 'doodle'].includes(t.kind)) {
    throw new Error('bad tag in test')
  }
  return t as ShapeTag
}

describe('resolveTag', () => {
  it('maps a point on screen 1 with scale and downscale', () => {
    const r = resolveTag(tag('POINT', '784,490:Middle'), screens)
    expect(r).toEqual({
      fly: true,
      annotation: {
        displayId: 10,
        shape: { kind: 'ring', x: 1024, y: 640 },
        label: 'Middle',
        holdMs: 6000
      }
    })
  })

  it('uses screen 1 when the tag has no screen', () => {
    expect(resolveTag(tag('RING', '0,0'), screens)?.annotation.displayId).toBe(10)
  })

  it('maps a point on a second screen with its own scale', () => {
    const r = resolveTag(tag('RING', '784,441::screen2'), screens)
    expect(r?.annotation).toMatchObject({ displayId: 20, shape: { kind: 'ring', x: 960, y: 540 } })
    expect(r?.fly).toBe(false)
  })

  it('drops a tag for a screen that does not exist', () => {
    expect(resolveTag(tag('POINT', '1,2:x:screen3'), screens)).toBeNull()
  })

  it('maps a box to a rectangle', () => {
    const r = resolveTag(tag('BOX', '392,245,784,490'), screens)
    expect(r?.annotation.shape).toEqual({ kind: 'box', x: 512, y: 320, w: 1024, h: 640 })
  })

  it('keeps a box positive and at least 8 px, and inside the screen', () => {
    const tiny = resolveTag(tag('BOX', '100,100,0,0'), screens)
    expect(tiny?.annotation.shape).toMatchObject({ kind: 'box', w: 8, h: 8 })
    const out = resolveTag(tag('BOX', '1500,900,900,900'), screens)
    const s = out?.annotation.shape
    if (s?.kind !== 'box') throw new Error('not a box')
    expect(s.x + s.w).toBeLessThanOrEqual(2048)
    expect(s.y + s.h).toBeLessThanOrEqual(1280)
  })

  it('maps a doodle box with scale and downscale', () => {
    const r = resolveTag(tag('DOODLE', 'star:784,490,98'), screens)
    expect(r?.annotation.shape).toMatchObject({ kind: 'doodle', x: 960, y: 576, w: 128, h: 128 })
  })

  it('keeps a doodle at the edge inside the screen, at its size', () => {
    const top = resolveTag(tag('DOODLE', 'star:0,0,80'), screens)?.annotation.shape
    expect(top).toMatchObject({ x: 0, y: 0, w: 104, h: 104 })
    const end = resolveTag(tag('DOODLE', 'star:1568,980,80'), screens)?.annotation.shape
    if (end?.kind !== 'doodle') throw new Error('not a doodle')
    expect(end.x + end.w).toBeLessThanOrEqual(2048)
    expect(end.y + end.h).toBeLessThanOrEqual(1280)
  })

  it('does not fly to a doodle', () => {
    expect(resolveTag(tag('DOODLE', 'star:100,100,80'), screens)?.fly).toBe(false)
  })

  it('maps both ends of an arrow and of a line', () => {
    const a = resolveTag(tag('ARROW', '0,0,1568,980'), screens)
    expect(a?.annotation.shape).toEqual({ kind: 'arrow', x1: 0, y1: 0, x2: 2047, y2: 1279 })
    const l = resolveTag(tag('LINE', '0,0,784,0:top:screen2'), screens)
    expect(l?.annotation).toMatchObject({
      displayId: 20,
      label: 'top',
      shape: { kind: 'line', x2: 960, y2: 0 }
    })
  })

  it('clamps a point outside of the image', () => {
    const r = resolveTag(tag('RING', '-50,99999'), screens)
    expect(r?.annotation.shape).toEqual({ kind: 'ring', x: 0, y: 1279 })
  })
})

describe('speechTiedIds', () => {
  const ring = { id: 1, shape: { kind: 'ring' as const, x: 1, y: 2 } }
  const doodle = {
    id: 2,
    shape: { kind: 'doodle' as const, x: 0, y: 0, w: 10, h: 10, strokes: [] }
  }

  it('lists only the doodle ids for the speech end', () => {
    expect(speechTiedIds([ring, doodle, { ...doodle, id: 5 }])).toEqual([2, 5])
  })

  it('lists no ids when the answer has no doodle', () => {
    expect(speechTiedIds([ring])).toEqual([])
  })

  it('waits about 1.5 s after the speech before the doodles clear', () => {
    expect(DOODLE_GRACE_MS).toBe(1500)
  })
})
