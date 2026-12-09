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

  it('arrow has a shaft and a head', () => {
    expect(markerPaths(arrow, 3).paths).toHaveLength(2)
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
