/**
 * Pinned annotations. A pin keeps a small picture of the target. On each new frame it looks
 * for the picture again, and it moves the shape by the same distance. It drops the pin when the
 * target is gone. This file has no Electron imports, so the unit tests can run it.
 */
import type { Shape } from './annotations'
import {
  MATCH_MAX,
  MIN_TEXTURE,
  clampRect,
  cropGray,
  locate,
  textureOf,
  type Gray,
  type Rect
} from './locate'

/** A pin is dropped after this many bad frames in a row. One bad frame can be a menu or a blink. */
export const LOST_AFTER = 2
/** Size of the picture that a pin keeps, in frame pixels. */
const ANCHOR = 56
const MIN_ANCHOR = 32
const MAX_ANCHOR = 96
/** A move of one frame pixel or less is noise. */
const NOISE = 1

export interface Pin {
  template: Gray
  /** Template pixels that our own drawing (ring, box, arrow, label) covers: 1 = skip. */
  mask: Uint8Array
  /** Top-left corner of the template in the frame, at the last good match. */
  x: number
  y: number
  /** Bad frames in a row. */
  misses: number
}

export type PinStep =
  | { kind: 'kept'; pin: Pin; score: number }
  | { kind: 'moved'; pin: Pin; dx: number; dy: number; score: number }
  | { kind: 'lost'; pin: Pin; score: number }

/** The part of a shape that the pin follows, in overlay pixels. */
export function anchorPoint(shape: Shape): { x: number; y: number; w: number; h: number } {
  switch (shape.kind) {
    case 'ring':
      return { x: shape.x, y: shape.y, w: 0, h: 0 }
    case 'box':
      return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2, w: shape.w, h: shape.h }
    case 'arrow':
      return { x: shape.x2, y: shape.y2, w: 0, h: 0 }
    case 'line':
      return { x: (shape.x1 + shape.x2) / 2, y: (shape.y1 + shape.y2) / 2, w: 0, h: 0 }
  }
}

/** The rectangle of the frame that a pin keeps for this shape. `scale` is frame px per overlay px. */
export function anchorRect(frame: Gray, shape: Shape, scale: number): Rect {
  const a = anchorPoint(shape)
  const side = Math.max(MIN_ANCHOR, Math.min(MAX_ANCHOR, Math.max(a.w, a.h) * scale || ANCHOR))
  return clampRect(frame, {
    x: a.x * scale - side / 2,
    y: a.y * scale - side / 2,
    w: side,
    h: side
  })
}

/** Stroke width of a drawn shape (halo and line) plus a margin, in overlay px. */
const DRAWN = 9

function segmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

/** True when the drawn shape or its label covers this overlay pixel. */
export function drawnAt(shape: Shape, label: string | null, x: number, y: number): boolean {
  let hit: boolean
  switch (shape.kind) {
    case 'ring':
      hit = Math.abs(Math.hypot(x - shape.x, y - shape.y) - 28) <= DRAWN
      break
    case 'box': {
      // Only the outline is drawn: a band of DRAWN px on each side of the border.
      const within = (d: number): boolean =>
        x >= shape.x - d &&
        x <= shape.x + shape.w + d &&
        y >= shape.y - d &&
        y <= shape.y + shape.h + d
      const inner = (d: number): boolean =>
        x >= shape.x + d &&
        x <= shape.x + shape.w - d &&
        y >= shape.y + d &&
        y <= shape.y + shape.h - d
      hit = within(DRAWN) && !inner(DRAWN)
      break
    }
    default:
      hit = segmentDistance(x, y, shape.x1, shape.y1, shape.x2, shape.y2) <= DRAWN
  }
  if (hit || !label) return hit
  // The label is a pill below the shape: about 7 px for each character, 26 px high.
  const a = anchorPoint(shape)
  const w = 7 * label.length + 24
  const top = shape.kind === 'ring' ? a.y + 36 : shape.kind === 'box' ? a.y + a.h / 2 + 8 : a.y + 8
  return Math.abs(x - a.x) <= w / 2 && y >= top - 4 && y <= top + 30
}

/**
 * Start a pin on the frame that the model saw. Returns null when the area has too little detail
 * to find again (a white page): such a shape is not pinned and fades as before.
 */
export function makePin(
  frame: Gray,
  shape: Shape,
  scale: number,
  label: string | null = null
): Pin | null {
  const r = anchorRect(frame, shape, scale)
  const template = cropGray(frame, r)
  if (textureOf(template) < MIN_TEXTURE) return null
  const mask = new Uint8Array(template.data.length)
  for (let ty = 0; ty < template.height; ty++) {
    for (let tx = 0; tx < template.width; tx++) {
      const ox = (r.x + tx + 0.5) / scale
      const oy = (r.y + ty + 0.5) / scale
      if (drawnAt(shape, label, ox, oy)) mask[ty * template.width + tx] = 1
    }
  }
  return { template, mask, x: r.x, y: r.y, misses: 0 }
}

/** Look for the pin in a new frame. */
export function trackPin(pin: Pin, frame: Gray): PinStep {
  const m = locate(frame, pin.template, { near: { x: pin.x, y: pin.y }, mask: pin.mask })
  const score = m?.score ?? Infinity
  if (!m || m.score > MATCH_MAX) {
    const misses = pin.misses + 1
    const next = { ...pin, misses }
    return misses >= LOST_AFTER
      ? { kind: 'lost', pin: next, score }
      : { kind: 'kept', pin: next, score }
  }
  const dx = m.x - pin.x
  const dy = m.y - pin.y
  if (Math.abs(dx) <= NOISE && Math.abs(dy) <= NOISE) {
    return { kind: 'kept', pin: { ...pin, misses: 0 }, score }
  }
  return { kind: 'moved', pin: { ...pin, x: m.x, y: m.y, misses: 0 }, dx, dy, score }
}

/** Move a shape by a distance in overlay pixels. */
export function shiftShape(shape: Shape, dx: number, dy: number): Shape {
  switch (shape.kind) {
    case 'ring':
    case 'box':
      return { ...shape, x: shape.x + dx, y: shape.y + dy }
    default:
      return {
        ...shape,
        x1: shape.x1 + dx,
        y1: shape.y1 + dy,
        x2: shape.x2 + dx,
        y2: shape.y2 + dy
      }
  }
}
