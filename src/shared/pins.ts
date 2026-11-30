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
const ANCHOR = 28
const MIN_ANCHOR = 16
const MAX_ANCHOR = 48
/** A move of one frame pixel or less is noise. */
const NOISE = 1

export interface Pin {
  template: Gray
  /** Top-left corner of the template in the frame, at the last good match. */
  x: number
  y: number
  /** Bad frames in a row. */
  misses: number
}

export type PinStep =
  | { kind: 'kept'; pin: Pin }
  | { kind: 'moved'; pin: Pin; dx: number; dy: number }
  | { kind: 'lost'; pin: Pin }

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

/**
 * Start a pin on the frame that the model saw. Returns null when the area has too little detail
 * to find again (a white page): such a shape is not pinned and fades as before.
 */
export function makePin(frame: Gray, shape: Shape, scale: number): Pin | null {
  const r = anchorRect(frame, shape, scale)
  const template = cropGray(frame, r)
  if (textureOf(template) < MIN_TEXTURE) return null
  return { template, x: r.x, y: r.y, misses: 0 }
}

/** Look for the pin in a new frame. */
export function trackPin(pin: Pin, frame: Gray): PinStep {
  const m = locate(frame, pin.template, { near: { x: pin.x, y: pin.y } })
  if (!m || m.score > MATCH_MAX) {
    const misses = pin.misses + 1
    const next = { ...pin, misses }
    return misses >= LOST_AFTER ? { kind: 'lost', pin: next } : { kind: 'kept', pin: next }
  }
  const dx = m.x - pin.x
  const dy = m.y - pin.y
  if (Math.abs(dx) <= NOISE && Math.abs(dy) <= NOISE) {
    return { kind: 'kept', pin: { ...pin, misses: 0 } }
  }
  return { kind: 'moved', pin: { ...pin, x: m.x, y: m.y, misses: 0 }, dx, dy }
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
