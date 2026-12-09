/**
 * Hand-drawn paths of the overlay shapes (ADR 0014). Local to (tx, ty), so a moved shape keeps
 * its wobble. No DOM use, so the unit tests can run it.
 */
import rough from 'roughjs'
import type { Drawable } from 'roughjs/bin/core'
import type { Shape } from '../shared/annotations'
import type { Point } from '../shared/doodles'

export interface MarkerPaths {
  tx: number
  ty: number
  paths: string[]
}

/** The radius of a ring, in overlay px. It is the radius of the old ring. */
export const RING_R = 28
/** Space between a shape and its label, in overlay px. */
const LABEL_GAP = 8
const HEAD_LEN = 16
const HEAD_ANGLE = (28 * Math.PI) / 180
/** How far the middle of an arrow bows to the side, as a part of its length. */
const ARROW_BOW = 0.06

const gen = rough.generator()

const style = (seed: number): Parameters<typeof gen.line>[4] => ({
  seed,
  roughness: 1.1,
  bowing: 1.2,
  disableMultiStroke: true,
  preserveVertices: false
})

const toD = (drawable: Drawable): string[] => gen.toPaths(drawable).map((p) => p.d)

/** A turn of this many degrees or more in a doodle stroke is a sharp corner (ADR 0014). */
const CORNER_TURN = 75
/**
 * A corner needs one side this long, in 0..100 units, because whole-number points bend a small
 * circle (ADR 0014).
 */
const CORNER_SIDE = 5

const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1])

/** How far the direction turns at `b`, in degrees (0..180). */
function turn(a: Point, b: Point, c: Point): number {
  const t = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]))
  const deg = (t * 180) / Math.PI
  return deg > 180 ? 360 - deg : deg
}

/** Splits a stroke at its sharp corners, on the 0..100 points: a stretched circle stays round (ADR 0014). */
function splitAtCorners(stroke: Point[]): Point[][] {
  // A repeated point has no direction, so it can hide a corner.
  const kept = stroke.filter((p, i) => p.join() !== stroke[i - 1]?.join())
  const pts = kept.length < 2 ? stroke : kept
  const pieces: Point[][] = []
  let piece: Point[] = []
  pts.forEach((p, i) => {
    piece.push(p)
    const [a, c] = [pts[i - 1], pts[i + 1]]
    const long = a && c && Math.max(dist(a, p), dist(p, c)) >= CORNER_SIDE
    if (long && turn(a, p, c) >= CORNER_TURN) {
      pieces.push(piece)
      piece = [p]
    }
  })
  pieces.push(piece)
  return pieces
}

/** The hand-drawn paths of a shape. The same `seed` gives the same wobble. */
export function markerPaths(shape: Shape, seed: number): MarkerPaths {
  const o = style(seed)
  switch (shape.kind) {
    case 'ring':
      return {
        tx: shape.x,
        ty: shape.y,
        paths: toD(gen.ellipse(0, 0, RING_R * 2, RING_R * 2, o))
      }
    case 'box':
      return { tx: shape.x, ty: shape.y, paths: toD(gen.rectangle(0, 0, shape.w, shape.h, o)) }
    case 'line':
      return {
        tx: shape.x1,
        ty: shape.y1,
        paths: toD(gen.line(0, 0, shape.x2 - shape.x1, shape.y2 - shape.y1, o))
      }
    case 'arrow': {
      const dx = shape.x2 - shape.x1
      const dy = shape.y2 - shape.y1
      const len = Math.max(1, Math.hypot(dx, dy))
      const mid: [number, number] = [
        dx / 2 - (dy / len) * len * ARROW_BOW,
        dy / 2 + (dx / len) * len * ARROW_BOW
      ]
      // The head points along the last part of the bowed shaft.
      const a = Math.atan2(dy - mid[1], dx - mid[0])
      const arm = (side: number): [number, number] => [
        dx - HEAD_LEN * Math.cos(a + side * HEAD_ANGLE),
        dy - HEAD_LEN * Math.sin(a + side * HEAD_ANGLE)
      ]
      return {
        tx: shape.x1,
        ty: shape.y1,
        paths: [
          ...toD(gen.curve([[0, 0], mid, [dx, dy]], o)),
          ...toD(gen.linearPath([arm(1), [dx, dy], arm(-1)], o))
        ]
      }
    }
    case 'doodle': {
      const { w, h } = shape
      // One path for each stroke keeps the draw-on order (ADR 0014).
      const paths = shape.strokes.map((stroke) =>
        splitAtCorners(stroke)
          .flatMap((piece) => {
            const pts = piece.map(([x, y]): Point => [(x / 100) * w, (y / 100) * h])
            // A two-point piece is a straight line. A longer piece is a smooth curve.
            return toD(pts.length < 3 ? gen.linearPath(pts, o) : gen.curve(pts, o))
          })
          // A later piece starts with L, not M, so the dash draws in pen order (ADR 0014).
          .map((d, i) => (i === 0 ? d : d.replace(/^M/, 'L')))
          .join(' ')
      )
      return { tx: shape.x, ty: shape.y, paths }
    }
  }
}

/**
 * Where the label of a shape goes, in overlay px. A ring or a box has its label below.
 * An arrow has its label at the tail, so the label never covers the target.
 */
export function labelAnchor(shape: Shape): {
  x: number
  y: number
  align: 'center' | 'start' | 'end'
} {
  switch (shape.kind) {
    case 'ring':
      return { x: shape.x, y: shape.y + RING_R + LABEL_GAP, align: 'center' }
    case 'box':
    case 'doodle':
      return { x: shape.x + shape.w / 2, y: shape.y + shape.h + LABEL_GAP, align: 'center' }
    case 'arrow':
      return { x: shape.x1, y: shape.y1, align: shape.x2 >= shape.x1 ? 'end' : 'start' }
    case 'line':
      return {
        x: (shape.x1 + shape.x2) / 2,
        y: (shape.y1 + shape.y2) / 2 + LABEL_GAP,
        align: 'center'
      }
  }
}
