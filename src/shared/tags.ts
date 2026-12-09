/**
 * Inline tags in the model reply, for example `[POINT:120,340:Save button:screen2]`.
 * The format is documented in docs/annotation-tags.md.
 * This file has no Electron imports, so the unit tests can run it.
 */
import { DOODLES, isDoodleName, type Point, type Strokes } from './doodles'
import { parsePlan } from './walkthrough'

export type Tag =
  | { kind: 'point' | 'ring'; x: number; y: number; label: string | null; screen: number | null }
  | {
      kind: 'box'
      x: number
      y: number
      w: number
      h: number
      label: string | null
      screen: number | null
    }
  | {
      kind: 'arrow' | 'line'
      x1: number
      y1: number
      x2: number
      y2: number
      label: string | null
      screen: number | null
    }
  /** A doodle from the set, or a free sketch. x,y,w,h is its box (ADR 0014). */
  | {
      kind: 'doodle'
      x: number
      y: number
      w: number
      h: number
      strokes: Strokes
      label: string | null
      screen: number | null
    }
  | { kind: 'suggest'; text: string }
  /** A plan for a step-by-step walkthrough (see docs/walkthrough.md). */
  | { kind: 'walkthrough'; title: string; goals: string[] }
  /** Walkthrough: this step is already done on the screen. */
  | { kind: 'skip' }
  /** Walkthrough: the whole task is done. */
  | { kind: 'finish' }
  /** The user stated a lasting preference (see docs/memory.md). */
  | { kind: 'remember'; text: string }
  /** The user asked OpenRobin to do a task: start an agent job (ADR 0012). */
  | { kind: 'do'; text: string }

/** A tag that marks a place on the screen. */
export type ShapeTag = Exclude<
  Tag,
  { kind: 'suggest' | 'walkthrough' | 'skip' | 'finish' | 'remember' | 'do' }
>

export type Segment = { type: 'text'; text: string } | { type: 'tag'; tag: Tag }

const NAMES = [
  'POINT',
  'RING',
  'BOX',
  'ARROW',
  'LINE',
  'DOODLE',
  'SKETCH',
  'SUGGEST',
  'WALKTHROUGH',
  'SKIP',
  'FINISH',
  'REMEMBER',
  'DO'
] as const
type Name = (typeof NAMES)[number]

/** A tag longer than this is not a tag: the text is spoken as it is. */
const MAX_TAG_CHARS = 240
/** A walkthrough plan holds up to 15 goals, so it is longer. */
const MAX_PLAN_CHARS = 1600
/** A sketch holds up to 8 strokes of points, so it is longer too (ADR 0014). */
const MAX_SKETCH_CHARS = 1200
const maxChars = (name: Name): number =>
  name === 'WALKTHROUGH' ? MAX_PLAN_CHARS : name === 'SKETCH' ? MAX_SKETCH_CHARS : MAX_TAG_CHARS
const MIN_DOODLE = 24
const MAX_DOODLE = 400
const MAX_STROKES = 8
const MAX_POINTS = 48
const MAX_REMEMBER_CHARS = 160
const MAX_DO_CHARS = 200
const MAX_LABEL_CHARS = 40
const MAX_SUGGEST_CHARS = 80

const NUMBER = /^-?\d+(?:\.\d+)?$/

function numbers(field: string | undefined, count: number): number[] | null {
  if (field === undefined) return null
  const parts = field.split(',').map((s) => s.trim())
  if (parts.length !== count || !parts.every((p) => NUMBER.test(p))) return null
  return parts.map(Number)
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** `x y x y ...;x y ...` in a 0..100 box. Returns null when any stroke is broken. */
function parseStrokes(field: string | undefined): Strokes | null {
  if (field === undefined) return null
  const strokes: Strokes = []
  for (const raw of field.split(';')) {
    const parts = raw.trim().split(/\s+/)
    if (parts.length < 4 || parts.length % 2 !== 0 || parts.length > MAX_POINTS * 2) return null
    if (!parts.every((p) => NUMBER.test(p))) return null
    const pts: Point[] = []
    for (let i = 0; i < parts.length; i += 2) {
      pts.push([clamp(Number(parts[i]), 0, 100), clamp(Number(parts[i + 1]), 0, 100)])
    }
    strokes.push(pts)
  }
  return strokes.length <= MAX_STROKES ? strokes : null
}

/** The optional `label` and `screenN` fields after the coordinates. */
function labelAndScreen(rest: string[]): { label: string | null; screen: number | null } {
  let screen: number | null = null
  const last = rest[rest.length - 1]?.trim()
  const m = last === undefined ? null : /^screen\s*(\d{1,2})$/i.exec(last)
  if (m?.[1]) {
    screen = Number(m[1])
    rest = rest.slice(0, -1)
  }
  return { label: cleanLabel(rest.join(':')), screen }
}

function cleanLabel(raw: string): string | null {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_CHARS).trim()
  return text || null
}

/** Parse the text between `[NAME:` and `]`. Returns null for a malformed tag. */
export function parseTag(name: Name, body: string): Tag | null {
  if (name === 'SUGGEST') {
    const text = body.replace(/\s+/g, ' ').trim().slice(0, MAX_SUGGEST_CHARS).trim()
    return text ? { kind: 'suggest', text } : null
  }
  if (name === 'WALKTHROUGH') {
    const plan = parsePlan(body)
    return plan ? { kind: 'walkthrough', title: plan.title, goals: plan.goals } : null
  }
  if (name === 'SKIP') return { kind: 'skip' }
  if (name === 'FINISH') return { kind: 'finish' }
  if (name === 'REMEMBER') {
    const text = body.replace(/\s+/g, ' ').trim().slice(0, MAX_REMEMBER_CHARS).trim()
    return text ? { kind: 'remember', text } : null
  }
  if (name === 'DO') {
    const text = body.replace(/\s+/g, ' ').trim().slice(0, MAX_DO_CHARS).trim()
    return text ? { kind: 'do', text } : null
  }
  const fields = body.split(':')
  if (name === 'DOODLE') {
    const doodle = fields[0]?.trim().toLowerCase() ?? ''
    const nums = numbers(fields[1], 3)
    if (!isDoodleName(doodle) || !nums) return null
    const [cx = 0, cy = 0, raw = 0] = nums
    const size = clamp(raw, MIN_DOODLE, MAX_DOODLE)
    const x = cx - size / 2
    const y = cy - size / 2
    return {
      kind: 'doodle',
      x,
      y,
      w: size,
      h: size,
      strokes: DOODLES[doodle],
      ...labelAndScreen(fields.slice(2))
    }
  }
  if (name === 'SKETCH') {
    const box = numbers(fields[0], 4)
    const strokes = parseStrokes(fields[1])
    if (!box || !strokes) return null
    const [x = 0, y = 0, w = 0, h = 0] = box
    return { kind: 'doodle', x, y, w, h, strokes, ...labelAndScreen(fields.slice(2)) }
  }
  const coords = numbers(fields[0], name === 'POINT' || name === 'RING' ? 2 : 4)
  if (!coords) return null
  const { label, screen } = labelAndScreen(fields.slice(1))
  const [a = 0, b = 0, c = 0, d = 0] = coords
  switch (name) {
    case 'POINT':
      return { kind: 'point', x: a, y: b, label, screen }
    case 'RING':
      return { kind: 'ring', x: a, y: b, label, screen }
    case 'BOX':
      return { kind: 'box', x: a, y: b, w: c, h: d, label, screen }
    case 'ARROW':
      return { kind: 'arrow', x1: a, y1: b, x2: c, y2: d, label, screen }
    case 'LINE':
      return { kind: 'line', x1: a, y1: b, x2: c, y2: d, label, screen }
  }
}

/**
 * Splits streamed text into plain text and tags. A chunk can end in the middle of a tag.
 * The stream holds back only a `[` that can still become a known tag. Other text, for
 * example "press [Enter]", passes through at once.
 */
export class TagStream {
  private buf = ''
  /** True while the stream drops the rest of an over-long SKETCH, up to its `]`. */
  private skipping = false

  push(chunk: string): Segment[] {
    this.buf += chunk
    return this.drain(false)
  }

  /** Call at the end of the stream. A tag that never closed is dropped, not spoken. */
  end(): Segment[] {
    return this.drain(true)
  }

  private drain(final: boolean): Segment[] {
    const out: Segment[] = []
    const text = (t: string): void => {
      if (!t) return
      const prev = out[out.length - 1]
      if (prev?.type === 'text') prev.text += t
      else out.push({ type: 'text', text: t })
    }
    for (;;) {
      if (this.skipping) {
        const end = this.buf.indexOf(']')
        if (end < 0) {
          this.buf = ''
          if (final) this.skipping = false
          return out
        }
        this.buf = this.buf.slice(end + 1)
        this.skipping = false
        continue
      }
      const i = this.buf.indexOf('[')
      if (i < 0) {
        text(this.buf)
        this.buf = ''
        return out
      }
      text(this.buf.slice(0, i))
      const rest = this.buf.slice(i)
      const upper = rest.toUpperCase()
      const full = NAMES.find((n) => upper.startsWith(`[${n}:`))
      if (full) {
        const end = rest.indexOf(']')
        if (end < 0) {
          if (rest.length > maxChars(full) && full === 'SKETCH') {
            // A sketch is only numbers: drop it in silence, never speak it (ADR 0014).
            this.skipping = true
            this.buf = rest
            continue
          }
          if (rest.length > maxChars(full)) {
            text('[')
            this.buf = rest.slice(1)
            continue
          }
          this.buf = final ? '' : rest
          return out
        }
        const tag = parseTag(full, rest.slice(full.length + 2, end))
        const tooLong = full === 'SKETCH' && end > MAX_SKETCH_CHARS
        if (tag && !tooLong) out.push({ type: 'tag', tag })
        this.buf = rest.slice(end + 1)
        continue
      }
      if (NAMES.some((n) => `[${n}:`.startsWith(upper))) {
        if (final) {
          text(rest)
          this.buf = ''
        } else this.buf = rest
        return out
      }
      text('[')
      this.buf = rest.slice(1)
    }
  }
}
