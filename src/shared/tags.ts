/**
 * Inline tags in the model reply, for example `[POINT:120,340:Save button:screen2]`.
 * The format is documented in docs/annotation-tags.md.
 * This file has no Electron imports, so the unit tests can run it.
 */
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
  | { kind: 'suggest'; text: string }
  /** A plan for a step-by-step walkthrough (see docs/walkthrough.md). */
  | { kind: 'walkthrough'; title: string; goals: string[] }
  /** Walkthrough: this step is already done on the screen. */
  | { kind: 'skip' }
  /** Walkthrough: the whole task is done. */
  | { kind: 'finish' }
  /** The user stated a lasting preference (see docs/memory.md). */
  | { kind: 'remember'; text: string }

/** A tag that marks a place on the screen. */
export type ShapeTag = Exclude<
  Tag,
  { kind: 'suggest' | 'walkthrough' | 'skip' | 'finish' | 'remember' }
>

export type Segment = { type: 'text'; text: string } | { type: 'tag'; tag: Tag }

const NAMES = [
  'POINT',
  'RING',
  'BOX',
  'ARROW',
  'LINE',
  'SUGGEST',
  'WALKTHROUGH',
  'SKIP',
  'FINISH',
  'REMEMBER'
] as const
type Name = (typeof NAMES)[number]

/** A tag longer than this is not a tag: the text is spoken as it is. */
const MAX_TAG_CHARS = 240
/** A walkthrough plan holds up to 15 goals, so it is longer. */
const MAX_PLAN_CHARS = 1600
const maxChars = (name: Name): number => (name === 'WALKTHROUGH' ? MAX_PLAN_CHARS : MAX_TAG_CHARS)
const MAX_REMEMBER_CHARS = 160
const MAX_LABEL_CHARS = 40
const MAX_SUGGEST_CHARS = 80

const NUMBER = /^-?\d+(?:\.\d+)?$/

function numbers(field: string | undefined, count: number): number[] | null {
  if (field === undefined) return null
  const parts = field.split(',').map((s) => s.trim())
  if (parts.length !== count || !parts.every((p) => NUMBER.test(p))) return null
  return parts.map(Number)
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
  const fields = body.split(':')
  const coords = numbers(fields[0], name === 'POINT' || name === 'RING' ? 2 : 4)
  if (!coords) return null
  const rest = fields.slice(1)
  let screen: number | null = null
  const last = rest[rest.length - 1]?.trim()
  const m = last === undefined ? null : /^screen\s*(\d{1,2})$/i.exec(last)
  if (m?.[1]) {
    screen = Number(m[1])
    rest.pop()
  }
  const label = cleanLabel(rest.join(':'))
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
          if (rest.length > maxChars(full)) {
            text('[')
            this.buf = rest.slice(1)
            continue
          }
          this.buf = final ? '' : rest
          return out
        }
        const tag = parseTag(full, rest.slice(full.length + 2, end))
        if (tag) out.push({ type: 'tag', tag })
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
