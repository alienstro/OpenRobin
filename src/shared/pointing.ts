/**
 * Pure helpers for the "point at things" feature: parsing Claude's reply and mapping the
 * coordinates it returns (pixels of the image we sent) onto the overlay (logical CSS px).
 * No Electron imports here so it is unit-testable in CI.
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

export interface BuddyReply {
  /** What the buddy says out loud and shows in the bubble. */
  answer: string
  /** Where to point, in pixels of the image that was sent to the model. */
  point: Point | null
  /** Short caption shown next to the pointed-at spot. */
  label: string | null
}

/** JSON schema used for OpenRouter structured outputs (strict mode: all keys required). */
export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: 'Short spoken answer, 1-3 sentences, no markdown.' },
    point: {
      type: ['object', 'null'],
      properties: { x: { type: 'number' }, y: { type: 'number' } },
      required: ['x', 'y'],
      additionalProperties: false,
      description: 'Pixel coordinates in the screenshot to point at, or null.'
    },
    label: { type: ['string', 'null'], description: 'Two to four word caption for the point.' }
  },
  required: ['answer', 'point', 'label'],
  additionalProperties: false
} as const

function toNumber(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

function toPoint(v: unknown): Point | null {
  if (Array.isArray(v) && v.length === 2) {
    const x = toNumber(v[0])
    const y = toNumber(v[1])
    return x !== null && y !== null ? { x, y } : null
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const x = toNumber(o['x'])
    const y = toNumber(o['y'])
    return x !== null && y !== null ? { x, y } : null
  }
  return null
}

function tryJson(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

/** Extract a JSON object from model output: plain, fenced in ```json, or surrounded by prose. */
function extractJson(text: string): Record<string, unknown> | null {
  const candidates: string[] = [text.trim()]
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  if (fenced?.[1]) candidates.push(fenced[1].trim())
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1))
  for (const c of candidates) {
    const v = tryJson(c)
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
  }
  return null
}

/**
 * Parse the model's reply. Tolerant on purpose: if the model ignored the schema and answered
 * in plain prose, the prose becomes the answer (no pointing) instead of an error.
 */
export function parseReply(raw: string): BuddyReply {
  const obj = extractJson(raw)
  if (!obj) return { answer: stripFences(raw).trim(), point: null, label: null }
  const answer = typeof obj['answer'] === 'string' ? obj['answer'].trim() : ''
  const label = typeof obj['label'] === 'string' && obj['label'].trim() ? obj['label'].trim() : null
  return { answer, point: toPoint(obj['point']), label }
}

function stripFences(s: string): string {
  return s.replace(/```[a-z]*\s*/gi, '').replace(/```/g, '')
}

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
 * A multi-monitor capture can cover every screen (KDE's "fullscreen" is the whole desktop).
 * Returns the sub-rectangle (image px) that is the primary display, or null when the image
 * already is just the primary display. Assumes one uniform scale across the image.
 * `displays` are logical bounds in the global compositor space.
 */
export function primaryCropRect(image: Size, primary: Rect, displays: Rect[]): Rect | null {
  if (displays.length < 2) return null
  const minX = Math.min(...displays.map((d) => d.x))
  const minY = Math.min(...displays.map((d) => d.y))
  const maxX = Math.max(...displays.map((d) => d.x + d.width))
  const maxY = Math.max(...displays.map((d) => d.y + d.height))
  const union: Size = { width: maxX - minX, height: maxY - minY }
  const k = image.width / union.width
  // A primary-only image (e.g. from desktopCapturer) has the primary's aspect ratio, not the
  // whole desktop's: nothing to crop.
  const ratio = (w: number, h: number): number => w / h
  const near = (x: number, y: number): boolean => Math.abs(x - y) / y < 0.01
  if (
    near(ratio(image.width, image.height), ratio(primary.width, primary.height)) &&
    !near(ratio(union.width, union.height), ratio(primary.width, primary.height))
  ) {
    return null
  }
  const rect = {
    x: Math.round((primary.x - minX) * k),
    y: Math.round((primary.y - minY) * k),
    width: Math.round(primary.width * k),
    height: Math.round(primary.height * k)
  }
  if (rect.x + rect.width > image.width + 1 || rect.y + rect.height > image.height + 1) return null
  return rect
}
