/**
 * Maps a parsed tag onto the overlay of one display. The model answers in pixels of the image
 * of a screen. The overlay uses logical CSS pixels, so the map includes the scale of the screen.
 * This file has no Electron imports, so the unit tests can run it.
 */
import { mapToOverlay, type Size } from './pointing'
import type { ShapeTag } from './tags'
import type { Strokes } from './doodles'

/** One screen image that was sent to the model. `index` starts at 1, as in the tags. */
export interface ScreenInfo {
  index: number
  displayId: number
  /** Pixel size of the image that the model saw. */
  sent: Size
  /** Logical size of the display (CSS px of its overlay). */
  display: Size
}

/** A screen image with its data: URL. */
export interface ScreenShot extends ScreenInfo {
  /** data: URL of the JPEG that we send. */
  dataUrl: string
}

export type Shape =
  | { kind: 'ring'; x: number; y: number }
  | { kind: 'box'; x: number; y: number; w: number; h: number }
  | { kind: 'arrow' | 'line'; x1: number; y1: number; x2: number; y2: number }
  /** A doodle or a sketch: strokes in a 0..100 box, drawn into the box x,y,w,h (ADR 0012). */
  | { kind: 'doodle'; x: number; y: number; w: number; h: number; strokes: Strokes }

/** A shape in overlay CSS px of one display. */
export interface Annotation {
  displayId: number
  shape: Shape
  label: string | null
  /** How long the shape stays before it fades. `null`: it stays until the app removes it. */
  holdMs: number | null
}

export interface ResolvedTag {
  annotation: Annotation
  /** True for POINT: the robin also flies to the shape. */
  fly: boolean
}

export const HOLD_MS = 6000
/** A doodle clears this long after the speech of its answer ends (ADR 0012). */
export const DOODLE_GRACE_MS = 1500

/** The ids of the shapes that clear when the speech ends: the doodles and sketches. */
export function speechTiedIds(items: Array<{ id: number; shape: Shape }>): number[] {
  return items.filter((i) => i.shape.kind === 'doodle').map((i) => i.id)
}
const MIN_BOX = 8

/**
 * Find the screen of a tag (screen 1 when the tag has none) and map its coordinates.
 * Returns null when the screen does not exist, because a wrong screen means a wrong place.
 */
export function resolveTag(
  tag: ShapeTag,
  screens: ScreenInfo[],
  holdMs = HOLD_MS
): ResolvedTag | null {
  const screen = screens.find((s) => s.index === (tag.screen ?? 1))
  if (!screen) return null
  const at = (x: number, y: number): { x: number; y: number } =>
    mapToOverlay({ x, y }, screen.sent, screen.display)
  const make = (shape: Shape, fly = false): ResolvedTag => ({
    annotation: { displayId: screen.displayId, shape, label: tag.label, holdMs },
    fly
  })
  switch (tag.kind) {
    case 'point':
    case 'ring':
      return make({ kind: 'ring', ...at(tag.x, tag.y) }, tag.kind === 'point')
    case 'box': {
      const a = at(tag.x, tag.y)
      const b = at(tag.x + tag.w, tag.y + tag.h)
      const x = Math.min(a.x, b.x)
      const y = Math.min(a.y, b.y)
      return make({
        kind: 'box',
        x,
        y,
        w: Math.max(MIN_BOX, Math.abs(b.x - a.x)),
        h: Math.max(MIN_BOX, Math.abs(b.y - a.y))
      })
    }
    case 'doodle': {
      // Keep the size of a doodle and move it inside the screen, so it does not squash.
      const sx = screen.display.width / screen.sent.width
      const sy = screen.display.height / screen.sent.height
      const w = Math.max(MIN_BOX, Math.round(Math.abs(tag.w) * sx))
      const h = Math.max(MIN_BOX, Math.round(Math.abs(tag.h) * sy))
      const x0 = Math.min(tag.x, tag.x + tag.w) * sx
      const y0 = Math.min(tag.y, tag.y + tag.h) * sy
      const x = Math.round(Math.min(Math.max(0, x0), Math.max(0, screen.display.width - w)))
      const y = Math.round(Math.min(Math.max(0, y0), Math.max(0, screen.display.height - h)))
      return make({ kind: 'doodle', x, y, w, h, strokes: tag.strokes })
    }
    case 'arrow':
    case 'line': {
      const a = at(tag.x1, tag.y1)
      const b = at(tag.x2, tag.y2)
      return make({ kind: tag.kind, x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    }
  }
}
