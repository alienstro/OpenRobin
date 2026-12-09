import { describe, expect, it } from 'vitest'
import type { Shape } from '../src/shared/annotations'
import { DOODLES } from '../src/shared/doodles'
import { labelAnchor, markerPaths } from '../src/renderer/marker'

const ring: Shape = { kind: 'ring', x: 100, y: 100 }
const box: Shape = { kind: 'box', x: 10, y: 20, w: 300, h: 60 }
const arrow: Shape = { kind: 'arrow', x1: 200, y1: 394, x2: 368, y2: 362 }
const star: Shape = { kind: 'doodle', x: 40, y: 60, w: 120, h: 120, strokes: DOODLES.star }

describe('markerPaths', () => {
  it('same seed gives the same paths', () => {
    expect(markerPaths(ring, 7)).toEqual(markerPaths(ring, 7))
  })

  it('another seed gives other paths', () => {
    expect(markerPaths(ring, 7).paths[0]).not.toBe(markerPaths(ring, 8).paths[0])
  })

  it('same wobble after a move', () => {
    const a = markerPaths(ring, 7)
    const b = markerPaths({ kind: 'ring', x: 300, y: 50 }, 7)
    expect(b.paths).toEqual(a.paths)
    expect([b.tx, b.ty]).not.toEqual([a.tx, a.ty])
  })

  it('draws one path for each doodle stroke', () => {
    const apple: Shape = { ...star, strokes: DOODLES.apple }
    expect(markerPaths(star, 1).paths).toHaveLength(DOODLES.star.length)
    expect(markerPaths(apple, 1).paths).toHaveLength(DOODLES.apple.length)
  })

  it('a sketch keeps the same wobble after a move', () => {
    const a = markerPaths(sketch([square]), 7)
    const b = markerPaths({ ...sketch([square]), x: 500, y: 9 }, 7)
    expect(b.paths).toEqual(a.paths)
  })

  it('arrow has a shaft and a head', () => {
    expect(markerPaths(arrow, 3).paths).toHaveLength(2)
  })
})

// #57: a sketch keeps its square corners, and round strokes stay one smooth curve.
const square: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
  [0, 0]
]
const circle = DOODLES.sun[0]
const sketch = (
  strokes: [number, number][][],
  w = 200,
  h = 200
): Extract<Shape, { kind: 'doodle' }> => ({
  kind: 'doodle',
  x: 0,
  y: 0,
  w,
  h,
  strokes
})
/** The count of pieces in a path: the first starts with M, each later piece with L. */
const subpaths = (d: string): number => d.match(/[ML]/g)?.length ?? 0
const coords = (d: string): number[] => (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)

describe('markerPaths: sketch corners', () => {
  it('a square stroke has straight sides and stays inside its box', () => {
    const [d] = markerPaths(sketch([square]), 3).paths
    for (const n of coords(d)) expect(Math.abs(n - 100)).toBeLessThan(110)
    expect(subpaths(d)).toBe(4)
  })

  it('a split stroke stays one subpath, so it draws on in pen order', () => {
    expect(markerPaths(sketch([square]), 3).paths[0].match(/M/g)).toHaveLength(1)
  })

  it('a circle stays round and a square stays square in one sketch', () => {
    const [round, box4] = markerPaths(sketch([circle, square]), 3).paths
    expect(subpaths(round)).toBe(1)
    expect(subpaths(box4)).toBe(4)
  })

  it('a 2-point stroke draws as one straight line', () => {
    const [d] = markerPaths(
      sketch([
        [
          [0, 50],
          [100, 50]
        ]
      ]),
      3
    ).paths
    expect(subpaths(d)).toBe(1)
    const ys = coords(d).filter((_, i) => i % 2 === 1)
    for (const y of ys) expect(Math.abs(y - 100)).toBeLessThan(10)
  })

  it('a circle that the box stretches flat stays one curve', () => {
    expect(subpaths(markerPaths(sketch([circle], 400, 40), 3).paths[0])).toBe(1)
  })

  it('a repeated point does not hide a corner', () => {
    const twice: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 0],
      [100, 100]
    ]
    expect(subpaths(markerPaths(sketch([twice]), 3).paths[0])).toBe(2)
  })

  it('a small circle of whole-number points stays one curve', () => {
    // An eye of radius 2: the rounding gives turns of 90 degrees.
    const eye: [number, number][] = [
      [52, 50],
      [51, 51],
      [50, 52],
      [49, 51],
      [48, 50],
      [49, 49],
      [50, 48],
      [51, 49],
      [52, 50]
    ]
    expect(subpaths(markerPaths(sketch([eye]), 3).paths[0])).toBe(1)
  })

  it('a thin bar keeps its square corners', () => {
    const bar: [number, number][] = [
      [0, 0],
      [60, 0],
      [60, 3],
      [0, 3],
      [0, 0]
    ]
    expect(subpaths(markerPaths(sketch([bar]), 3).paths[0])).toBe(4)
  })

  it('the round built-in doodles keep their curves', () => {
    const round = [DOODLES.apple[0], DOODLES.cloud[0], DOODLES.sun[0], DOODLES.smiley[0]]
    for (const d of markerPaths(sketch(round), 3).paths) expect(subpaths(d)).toBe(1)
    // The heart splits only at the cusp between its two round lobes.
    expect(subpaths(markerPaths(sketch(DOODLES.heart), 3).paths[0])).toBe(2)
  })
})

describe('labelAnchor', () => {
  it('arrow label sits at the tail', () => {
    expect(labelAnchor(arrow)).toEqual({ x: 200, y: 394, align: 'end' })
  })

  it('ring and box labels sit below', () => {
    expect(labelAnchor(ring).y).toBeGreaterThan(100 + 28)
    expect(labelAnchor(box).y).toBeGreaterThan(20 + 60)
  })

  it('doodle label sits below the box', () => {
    expect(labelAnchor(star)).toEqual({ x: 100, y: 188, align: 'center' })
  })
})
