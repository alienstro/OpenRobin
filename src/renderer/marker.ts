/**
 * Hand-drawn paths of the overlay shapes (ADR 0014). Local to (tx, ty), so a moved shape keeps
 * its wobble. No DOM use, so the unit tests can run it.
 */
import rough from 'roughjs'
import type { Drawable } from 'roughjs/bin/core'
import type { Shape } from '../shared/annotations'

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
      const paths = shape.strokes.flatMap((stroke) => {
        const pts = stroke.map(([x, y]): [number, number] => [(x / 100) * w, (y / 100) * h])
        // A two-point stroke (a dot, a ray) is a line. Longer strokes are smooth curves.
        return toD(pts.length < 3 ? gen.linearPath(pts, o) : gen.curve(pts, o))
      })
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
