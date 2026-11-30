/**
 * Pure geometry for the "point at things" feature. The model answers in pixels of the image
 * that we sent. These helpers map those pixels onto the overlay (logical CSS px).
 * This file has no Electron imports, so the unit tests can run it.
 */

export interface Size {
  width: number
  height: number
}
export interface Point {
  x: number
  y: number
}
export interface Rect extends Point, Size {}

/** Largest size that fits `maxEdge` on the long side, keeping the aspect ratio, never upscaling. */
export function fitSize(width: number, height: number, maxEdge: number): Size {
  const k = Math.min(1, maxEdge / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

export function clampPoint(p: Point, size: Size): Point {
  return {
    x: Math.min(Math.max(p.x, 0), size.width - 1),
    y: Math.min(Math.max(p.y, 0), size.height - 1)
  }
}

/**
 * Map a point in the image that was sent to the model onto the overlay.
 * `sent` is the image size the model saw (any scale), `display` is the display's logical size
 * (CSS px, what the overlay uses). Because both cover the same screen area, a ratio is all we
 * need: it handles HiDPI (physical vs logical) and our downscaling in one step.
 */
export function mapToOverlay(p: Point, sent: Size, display: Size): Point {
  const c = clampPoint(p, sent)
  return {
    x: Math.round((c.x / sent.width) * display.width),
    y: Math.round((c.y / sent.height) * display.height)
  }
}

/**
 * A capture can cover every screen (the KDE "fullscreen" capture is the whole desktop).
 * Returns the sub-rectangle (image px) of the `target` display, or null when the image
 * already is just that display. The function assumes one scale for the whole image.
 * `displays` are logical bounds in the global compositor space. They can have a negative origin.
 */
export function displayCropRect(image: Size, target: Rect, displays: Rect[]): Rect | null {
  if (displays.length < 2) return null
  const minX = Math.min(...displays.map((d) => d.x))
  const minY = Math.min(...displays.map((d) => d.y))
  const maxX = Math.max(...displays.map((d) => d.x + d.width))
  const maxY = Math.max(...displays.map((d) => d.y + d.height))
  const union: Size = { width: maxX - minX, height: maxY - minY }
  const k = image.width / union.width
  // An image of one display (for example from desktopCapturer) has the aspect ratio of that
  // display, not of the whole desktop. Then there is nothing to crop.
  const ratio = (w: number, h: number): number => w / h
  const near = (x: number, y: number): boolean => Math.abs(x - y) / y < 0.01
  if (
    near(ratio(image.width, image.height), ratio(target.width, target.height)) &&
    !near(ratio(union.width, union.height), ratio(target.width, target.height))
  ) {
    return null
  }
  const rect = {
    x: Math.round((target.x - minX) * k),
    y: Math.round((target.y - minY) * k),
    width: Math.round(target.width * k),
    height: Math.round(target.height * k)
  }
  if (rect.x + rect.width > image.width + 1 || rect.y + rect.height > image.height + 1) return null
  return rect
}

const contains = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height

/** The display that holds `point` (global logical px), or null. */
export function displayAt<T extends { bounds: Rect }>(displays: T[], point: Point): T | null {
  return displays.find((d) => contains(d.bounds, point)) ?? null
}

/**
 * Order the displays for the model: the display with the pointer first (it is "screen 1"),
 * the others from left to right. With no pointer position, `fallback` goes first.
 */
export function orderDisplays<T extends { bounds: Rect }>(
  displays: T[],
  pointer: Point | null,
  fallback: T | undefined
): T[] {
  const first = (pointer && displayAt(displays, pointer)) || fallback || displays[0]
  const rest = displays
    .filter((d) => d !== first)
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
  return first ? [first, ...rest] : rest
}

/**
 * Where a small panel goes: just below the robin, left edges aligned, or above it when there
 * is no room. `pointer` is the cursor tip. The robin sits at +24,+24 and is 56 px big.
 * `bounds` is the display, in the same global px as the pointer.
 */
export function placePanel(pointer: Point, size: Size, bounds: Rect): Point {
  const margin = 8
  const left = pointer.x + 24
  const below = pointer.y + 24 + 56 + 10
  const above = pointer.y + 24 - 10 - size.height
  const top = below + size.height + margin <= bounds.y + bounds.height ? below : above
  return {
    x: Math.round(
      Math.max(bounds.x + margin, Math.min(left, bounds.x + bounds.width - size.width - margin))
    ),
    y: Math.round(
      Math.max(bounds.y + margin, Math.min(top, bounds.y + bounds.height - size.height - margin))
    )
  }
}
