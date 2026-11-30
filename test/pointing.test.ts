import { describe, expect, it } from 'vitest'
import {
  clampPoint,
  fitSize,
  mapToOverlay,
  orderDisplays,
  displayAt,
  placePanel,
  displayCropRect
} from '../src/shared/pointing'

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

describe('displayCropRect', () => {
  const primary = { x: 0, y: 0, width: 2048, height: 1280 }

  it('returns null with a single display', () => {
    expect(displayCropRect({ width: 2560, height: 1600 }, primary, [primary])).toBeNull()
  })

  it('crops the primary display out of a two-monitor capture (scale 1.25)', () => {
    const right = { x: 2048, y: 0, width: 1920, height: 1080 }
    // union is 3968x1280 logical -> 4960x1600 physical at 1.25
    const rect = displayCropRect({ width: 4960, height: 1600 }, primary, [primary, right])
    expect(rect).toEqual({ x: 0, y: 0, width: 2560, height: 1600 })
  })

  it('handles a primary display that is not at the origin', () => {
    const left = { x: 0, y: 0, width: 1920, height: 1080 }
    const main = { x: 1920, y: 0, width: 2560, height: 1440 }
    const rect = displayCropRect({ width: 4480, height: 1440 }, main, [left, main])
    expect(rect).toEqual({ x: 1920, y: 0, width: 2560, height: 1440 })
  })

  it('returns null when the image is already only the primary display', () => {
    const right = { x: 2048, y: 0, width: 1920, height: 1080 }
    expect(displayCropRect({ width: 2560, height: 1600 }, primary, [primary, right])).toBeNull()
  })

  it('crops a second display when the desktop has a negative origin', () => {
    const left = { x: -1920, y: 0, width: 1920, height: 1080 }
    const main = { x: 0, y: 0, width: 2560, height: 1440 }
    // union 4480x1440 at scale 1
    expect(displayCropRect({ width: 4480, height: 1440 }, left, [left, main])).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1080
    })
    expect(displayCropRect({ width: 4480, height: 1440 }, main, [left, main])).toEqual({
      x: 1920,
      y: 0,
      width: 2560,
      height: 1440
    })
  })
})

describe('orderDisplays', () => {
  const a = { id: 1, bounds: { x: -1920, y: 0, width: 1920, height: 1080 } }
  const b = { id: 2, bounds: { x: 0, y: 0, width: 2560, height: 1440 } }
  const c = { id: 3, bounds: { x: 2560, y: 0, width: 1920, height: 1080 } }

  it('puts the display with the pointer first and sorts the rest left to right', () => {
    expect(orderDisplays([b, c, a], { x: 3000, y: 10 }, b).map((d) => d.id)).toEqual([3, 1, 2])
  })

  it('uses the fallback when the pointer is unknown or outside', () => {
    expect(orderDisplays([a, b, c], null, b).map((d) => d.id)).toEqual([2, 1, 3])
    expect(orderDisplays([a, b, c], { x: 99999, y: 0 }, b).map((d) => d.id)).toEqual([2, 1, 3])
  })

  it('finds the display at a negative coordinate', () => {
    expect(displayAt([a, b], { x: -5, y: 5 })?.id).toBe(1)
  })
})

describe('placePanel', () => {
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 }
  const size = { width: 380, height: 64 }

  it('goes below the robin, aligned to its left edge', () => {
    expect(placePanel({ x: 500, y: 300 }, size, bounds)).toEqual({ x: 524, y: 390 })
  })

  it('goes above the robin near the bottom edge', () => {
    const p = placePanel({ x: 500, y: 1000 }, size, bounds)
    expect(p.y).toBeLessThan(1000)
  })

  it('stays inside the display at the right edge', () => {
    expect(placePanel({ x: 1900, y: 300 }, size, bounds).x).toBe(1920 - 380 - 8)
  })

  it('works on a display with a negative origin', () => {
    const left = { x: -1920, y: 0, width: 1920, height: 1080 }
    const p = placePanel({ x: -1900, y: 20 }, size, left)
    expect(p.x).toBeGreaterThanOrEqual(-1920)
    expect(p.x + size.width).toBeLessThanOrEqual(0)
  })
})
