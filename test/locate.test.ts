import { describe, expect, it } from 'vitest'
import {
  changedShare,
  cropGray,
  locate,
  MATCH_MAX,
  textureOf,
  type Gray
} from '../src/shared/locate'
import { LOST_AFTER, drawnMask, makePin, shiftShape, trackPin } from '../src/shared/pins'

/** A frame with a repeatable noise pattern, so every place looks different. */
function noise(width: number, height: number, seed = 1): Gray {
  const data = new Uint8Array(width * height)
  let s = seed
  for (let i = 0; i < data.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    data[i] = s >>> 24
  }
  return { width, height, data }
}

/** Copy `src` into `dst` at x,y. */
function paste(dst: Gray, src: Gray, x: number, y: number): Gray {
  const out = { ...dst, data: dst.data.slice() }
  for (let r = 0; r < src.height; r++) {
    out.data.set(src.data.subarray(r * src.width, (r + 1) * src.width), (y + r) * dst.width + x)
  }
  return out
}

describe('locate', () => {
  const frame = noise(160, 100)
  const tpl = cropGray(frame, { x: 60, y: 40, w: 24, h: 24 })

  it('finds the template at the same place', () => {
    const m = locate(frame, tpl, { near: { x: 60, y: 40 } })
    expect(m).toMatchObject({ x: 60, y: 40 })
    expect(m?.score).toBeLessThan(1)
  })

  it('follows a scroll inside the local window', () => {
    const scrolled = paste(noise(160, 100, 9), tpl, 60, 48)
    expect(locate(scrolled, tpl, { near: { x: 60, y: 40 } })).toMatchObject({ x: 60, y: 48 })
  })

  it('finds a far move with the whole-frame search', () => {
    const moved = paste(noise(160, 100, 9), tpl, 100, 70)
    const m = locate(moved, tpl, { near: { x: 60, y: 40 } })
    expect(m).toMatchObject({ x: 100, y: 70 })
    expect(m?.score).toBeLessThanOrEqual(MATCH_MAX)
  })

  it('still matches when a drawing covers a part of the target', () => {
    const covered = paste(
      frame,
      { width: 24, height: 7, data: new Uint8Array(24 * 7).fill(255) },
      60,
      40
    )
    const m = locate(covered, tpl, { near: { x: 60, y: 40 } })
    expect(m).toMatchObject({ x: 60, y: 40 })
    expect(m?.score).toBeLessThanOrEqual(MATCH_MAX)
  })

  it('gives a bad score when the target is gone', () => {
    const other = noise(160, 100, 77)
    const m = locate(other, tpl, { near: { x: 60, y: 40 } })
    expect(m?.score).toBeGreaterThan(MATCH_MAX)
  })

  it('returns null for a template that is bigger than the frame', () => {
    expect(locate(noise(10, 10), tpl)).toBeNull()
  })
})

/** Sparse bright "text" on a dark flat background: the hard case for a plain match. */
function sparse(width: number, height: number, seed: number): Gray {
  const data = new Uint8Array(width * height).fill(20)
  let s = seed
  for (let i = 0; i < data.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    if (s >>> 24 < 40) data[i] = 180 + ((s >>> 8) & 63)
  }
  return { width, height, data }
}

describe('locate on sparse content (text on a flat background)', () => {
  const frame = sparse(200, 120, 3)
  const tpl = cropGray(frame, { x: 80, y: 50, w: 30, h: 20 })

  it('finds a scrolled target and does not stay at the old place', () => {
    const scrolled = paste(
      sparse(200, 120, 8),
      cropGray(frame, { x: 0, y: 0, w: 200, h: 100 }),
      0,
      6
    )
    const m = locate(scrolled, tpl, { near: { x: 80, y: 50 } })
    expect(m).toMatchObject({ x: 80, y: 56 })
    expect(m?.score).toBeLessThanOrEqual(MATCH_MAX)
  })

  it('reports the target as gone when other text is there', () => {
    const m = locate(sparse(200, 120, 99), tpl, { near: { x: 80, y: 50 } })
    expect(m?.score).toBeGreaterThan(MATCH_MAX)
  })
})

describe('locate on a repeating pattern', () => {
  it('keeps the place that is nearest to the old one', () => {
    // Stripes every 20 px: the template matches at every period.
    const data = new Uint8Array(200 * 100)
    for (let y = 0; y < 100; y++) data.fill(y % 20 < 4 ? 220 : 30, y * 200, (y + 1) * 200)
    const frame: Gray = { width: 200, height: 100, data }
    const tpl = cropGray(frame, { x: 60, y: 40, w: 30, h: 20 })
    expect(locate(frame, tpl, { near: { x: 60, y: 40 } })).toMatchObject({ x: 60, y: 40 })
    // Stripes this thin also match one pixel off. The result is the nearest good place.
    const far = locate(frame, tpl, { near: { x: 60, y: 62 } })
    expect(far?.y).toBeGreaterThanOrEqual(60)
    expect(far?.y).toBeLessThanOrEqual(61)
  })
})

describe('textureOf and changedShare', () => {
  it('sees a blank area as flat and noise as detailed', () => {
    expect(textureOf({ width: 8, height: 8, data: new Uint8Array(64).fill(200) })).toBe(0)
    expect(textureOf(noise(8, 8))).toBeGreaterThan(30)
  })
  it('measures the share of changed pixels', () => {
    const a = noise(40, 40)
    expect(changedShare(a, a)).toBe(0)
    const b = paste(a, { width: 20, height: 40, data: new Uint8Array(800).fill(0) }, 0, 0)
    expect(changedShare(a, b)).toBeGreaterThan(0.3)
    expect(changedShare(a, noise(10, 10))).toBe(1)
  })
})

describe('pins', () => {
  const frame = noise(600, 400)
  const ring = { kind: 'ring', x: 100, y: 60 } as const
  // scale: frame px per overlay px
  const scale = 1

  it('does not pin a blank area', () => {
    const blank: Gray = { width: 600, height: 400, data: new Uint8Array(600 * 400).fill(240) }
    expect(makePin(blank, ring, scale)).toBeNull()
  })

  it('reports no move when the target stays', () => {
    const pin = makePin(frame, { ...ring, x: 300, y: 200 }, scale)
    expect(pin).not.toBeNull()
    expect(trackPin(pin!, frame).kind).toBe('kept')
  })

  it('reports the move after a scroll', () => {
    const shape = { kind: 'ring', x: 300, y: 200 } as const
    const pin = makePin(frame, shape, scale)!
    // The content moves 6 frame px down.
    const scrolled = paste(
      noise(600, 400, 5),
      cropGray(frame, { x: 0, y: 0, w: 600, h: 390 }),
      0,
      6
    )
    const step = trackPin(pin, scrolled)
    expect(step).toMatchObject({ kind: 'moved', dx: 0, dy: 6 })
    // 6 frame px are 6 overlay px
    expect(shiftShape(shape, 0, 6 / scale)).toEqual({ kind: 'ring', x: 300, y: 206 })
  })

  it('follows the target although its own ring and label cover a part of it', () => {
    const shape = { kind: 'ring', x: 300, y: 200 } as const
    const pin = makePin(frame, shape, scale)!
    const scrolled = paste(
      noise(600, 400, 5),
      cropGray(frame, { x: 0, y: 0, w: 600, h: 390 }),
      0,
      6
    )
    // The overlay still draws the ring and the label at the old place.
    const mask = drawnMask(scrolled, [{ shape, label: 'Save' }], scale)
    const drawn = { ...scrolled, data: scrolled.data.slice() }
    mask.forEach((m, i) => m && (drawn.data[i] = 255))
    expect(mask.some(Boolean)).toBe(true)
    expect(trackPin(pin, drawn, mask)).toMatchObject({ kind: 'moved', dx: 0, dy: 6 })
  })

  it('drops the pin only after two bad frames', () => {
    const pin = makePin(frame, { kind: 'ring', x: 300, y: 200 }, scale)!
    const gone = noise(600, 400, 99)
    const first = trackPin(pin, gone)
    expect(first.kind).toBe('kept')
    const second = trackPin(first.pin, gone)
    expect(second.kind).toBe('lost')
    expect(LOST_AFTER).toBe(2)
  })

  it('resets the count after a good frame', () => {
    const pin = makePin(frame, { kind: 'ring', x: 300, y: 200 }, scale)!
    const bad = trackPin(pin, noise(600, 400, 99))
    expect(trackPin(bad.pin, frame).pin.misses).toBe(0)
  })

  it('shifts arrows and boxes', () => {
    expect(shiftShape({ kind: 'arrow', x1: 1, y1: 2, x2: 3, y2: 4 }, 10, 20)).toEqual({
      kind: 'arrow',
      x1: 11,
      y1: 22,
      x2: 13,
      y2: 24
    })
    expect(shiftShape({ kind: 'box', x: 1, y: 2, w: 5, h: 6 }, -1, 1)).toEqual({
      kind: 'box',
      x: 0,
      y: 3,
      w: 5,
      h: 6
    })
  })
})
