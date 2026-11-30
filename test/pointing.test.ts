import { describe, expect, it } from 'vitest'
import {
  clampPoint,
  fitSize,
  mapToOverlay,
  parseReply,
  primaryCropRect
} from '../src/shared/pointing'

describe('parseReply', () => {
  it('parses the plain JSON object', () => {
    const r = parseReply('{"answer":"Click Save.","point":{"x":120,"y":45},"label":"Save"}')
    expect(r).toEqual({ answer: 'Click Save.', point: { x: 120, y: 45 }, label: 'Save' })
  })

  it('handles null point and label', () => {
    const r = parseReply('{"answer":"Hello!","point":null,"label":null}')
    expect(r).toEqual({ answer: 'Hello!', point: null, label: null })
  })

  it('strips ```json fences', () => {
    const r = parseReply('```json\n{"answer":"Hi","point":{"x":1,"y":2},"label":"A"}\n```')
    expect(r.point).toEqual({ x: 1, y: 2 })
    expect(r.answer).toBe('Hi')
  })

  it('finds JSON surrounded by prose', () => {
    const r = parseReply('Sure! {"answer":"Over there","point":[10,20],"label":null} Hope it helps')
    expect(r).toEqual({ answer: 'Over there', point: { x: 10, y: 20 }, label: null })
  })

  it('accepts numeric strings and rejects junk coordinates', () => {
    expect(parseReply('{"answer":"a","point":{"x":"5","y":"6"}}').point).toEqual({ x: 5, y: 6 })
    expect(parseReply('{"answer":"a","point":{"x":"nope","y":6}}').point).toBeNull()
    expect(parseReply('{"answer":"a","point":{"x":1}}').point).toBeNull()
    expect(parseReply('{"answer":"a","point":"top left"}').point).toBeNull()
  })

  it('falls back to plain prose as the answer', () => {
    expect(parseReply('  Just click the big button.  ')).toEqual({
      answer: 'Just click the big button.',
      point: null,
      label: null
    })
  })

  it('treats a missing answer as empty, not a crash', () => {
    expect(parseReply('{"point":{"x":1,"y":1}}').answer).toBe('')
  })

  it('ignores a blank label', () => {
    expect(parseReply('{"answer":"a","point":null,"label":"  "}').label).toBeNull()
  })

  it('does not choke on truncated JSON', () => {
    const r = parseReply('{"answer":"cut off')
    expect(r.point).toBeNull()
    expect(r.answer).toContain('cut off')
  })
})

describe('fitSize', () => {
  it('downscales the long edge and keeps the aspect ratio', () => {
    expect(fitSize(2560, 1600, 1568)).toEqual({ width: 1568, height: 980 })
    expect(fitSize(1600, 2560, 1568)).toEqual({ width: 980, height: 1568 })
  })
  it('never upscales', () => {
    expect(fitSize(800, 600, 1568)).toEqual({ width: 800, height: 600 })
  })
})

describe('mapToOverlay', () => {
  const display = { width: 2048, height: 1280 } // 2560x1600 physical at scale 1.25

  it('maps a point in the downscaled image to logical overlay px (HiDPI)', () => {
    const sent = { width: 1568, height: 980 }
    // Center of the sent image is the center of the display.
    expect(mapToOverlay({ x: 784, y: 490 }, sent, display)).toEqual({ x: 1024, y: 640 })
  })

  it('maps when the sent image is the full physical screenshot', () => {
    const sent = { width: 2560, height: 1600 }
    expect(mapToOverlay({ x: 2560 * 0.25, y: 1600 * 0.5 }, sent, display)).toEqual({
      x: 512,
      y: 640
    })
  })

  it('is the identity at scale 1 with no downscale', () => {
    const s = { width: 1920, height: 1080 }
    expect(mapToOverlay({ x: 333, y: 444 }, s, s)).toEqual({ x: 333, y: 444 })
  })

  it('clamps points outside the image', () => {
    const s = { width: 100, height: 50 }
    expect(mapToOverlay({ x: -20, y: 999 }, s, { width: 200, height: 100 })).toEqual({
      x: 0,
      y: Math.round((49 / 50) * 100)
    })
  })
})

describe('clampPoint', () => {
  it('keeps points inside [0, size-1]', () => {
    expect(clampPoint({ x: 500, y: -3 }, { width: 100, height: 100 })).toEqual({ x: 99, y: 0 })
  })
})

describe('primaryCropRect', () => {
  const primary = { x: 0, y: 0, width: 2048, height: 1280 }

  it('returns null with a single display', () => {
    expect(primaryCropRect({ width: 2560, height: 1600 }, primary, [primary])).toBeNull()
  })

  it('crops the primary display out of a two-monitor capture (scale 1.25)', () => {
    const right = { x: 2048, y: 0, width: 1920, height: 1080 }
    // union is 3968x1280 logical -> 4960x1600 physical at 1.25
    const rect = primaryCropRect({ width: 4960, height: 1600 }, primary, [primary, right])
    expect(rect).toEqual({ x: 0, y: 0, width: 2560, height: 1600 })
  })

  it('handles a primary display that is not at the origin', () => {
    const left = { x: 0, y: 0, width: 1920, height: 1080 }
    const main = { x: 1920, y: 0, width: 2560, height: 1440 }
    const rect = primaryCropRect({ width: 4480, height: 1440 }, main, [left, main])
    expect(rect).toEqual({ x: 1920, y: 0, width: 2560, height: 1440 })
  })

  it('returns null when the image is already only the primary display', () => {
    const right = { x: 2048, y: 0, width: 1920, height: 1080 }
    expect(primaryCropRect({ width: 2560, height: 1600 }, primary, [primary, right])).toBeNull()
  })
})
