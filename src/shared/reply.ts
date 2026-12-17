/**
 * Turns the streamed model reply into "spoken units": one sentence of text, plus the tags that
 * the voice must reach when it starts that sentence. Suggestion tags are kept apart.
 * This file has no Electron imports, so the unit tests can run it.
 */
import { TagStream, type Segment, type ShapeTag, type Tag } from './tags'
import type { Plan } from './walkthrough'

export interface SpokenUnit {
  /** One sentence, without tags and without markdown. Can be empty for a tag-only unit. */
  text: string
  /** Tags to run when the voice starts this unit. */
  tags: ShapeTag[]
}

/** A sentence shorter than this joins the next one: a tiny TTS request is not worth it. */
const MIN_FIRST_SENTENCE_CHARS = 12
const MIN_SENTENCE_CHARS = 24
/** A long run with no full stop can end at a comma, a semicolon or a colon. */
const SOFT_BREAK_CHARS = 140
const MAX_SUGGESTIONS = 3
const MAX_REMEMBERED = 3

const TERMINATOR = /[.!?…]+["'”’)\]]*$/
const ABBREVIATION = /(?:^|\s)(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|st|no|approx)\.$/i

function clean(text: string): string {
  return (
    text
      .replace(/[*`#]+/g, '')
      .replace(/\s+/g, ' ')
      // A removed tag can leave a space before the full stop.
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim()
  )
}

export class ReplyParser {
  private readonly stream = new TagStream()
  private cur = ''
  private curTags: SpokenUnit['tags'] = []
  /** A finished sentence. It waits one step, because a tag can follow it. */
  private ready: SpokenUnit | null = null
  private readonly seen = new Set<string>()
  readonly suggestions: string[] = []
  /** The walkthrough plan of the reply, if any. Only the first one counts. */
  plan: Plan | null = null
  /** The model says that this walkthrough step is already done. */
  skip = false
  /** The model says that the whole walkthrough task is done. */
  allDone = false
  /** Preferences that the user stated, as the model wrote them (see shared/memory.ts). */
  readonly remembered: string[] = []
  /** The task of the first DO tag: the loop starts an agent job with it (ADR 0015). */
  job: string | null = null
  /** All spoken text so far, for the conversation history. */
  spoken = ''

  push(chunk: string): SpokenUnit[] {
    return this.feed(this.stream.push(chunk))
  }

  end(): SpokenUnit[] {
    const out = this.feed(this.stream.end())
    if (this.ready) out.push(this.release())
    const text = clean(this.cur)
    if (text || this.curTags.length > 0) {
      out.push(this.finish({ text, tags: this.curTags }))
    }
    this.cur = ''
    this.curTags = []
    return out
  }

  private release(): SpokenUnit {
    const unit = this.ready as SpokenUnit
    this.ready = null
    return this.finish(unit)
  }

  private finish(unit: SpokenUnit): SpokenUnit {
    if (unit.text) this.spoken = this.spoken ? `${this.spoken} ${unit.text}` : unit.text
    return unit
  }

  private feed(segments: Segment[]): SpokenUnit[] {
    const out: SpokenUnit[] = []
    for (const seg of segments) {
      if (seg.type === 'text') this.feedText(seg.text, out)
      else this.feedTag(seg.tag)
    }
    return out
  }

  private feedTag(tag: Tag): void {
    if (tag.kind === 'walkthrough') {
      this.plan ??= { title: tag.title, goals: tag.goals }
      return
    }
    if (tag.kind === 'skip') {
      this.skip = true
      return
    }
    if (tag.kind === 'finish') {
      this.allDone = true
      return
    }
    if (tag.kind === 'do') {
      this.job ??= tag.text
      return
    }
    if (tag.kind === 'remember') {
      if (this.remembered.length < MAX_REMEMBERED) this.remembered.push(tag.text)
      return
    }
    if (tag.kind === 'suggest') {
      const key = tag.text.toLowerCase()
      if (this.suggestions.length < MAX_SUGGESTIONS && !this.seen.has(key)) {
        this.seen.add(key)
        this.suggestions.push(tag.text)
      }
      return
    }
    // A tag after a full stop belongs to the sentence before it.
    if (!this.cur.trim() && this.ready) this.ready.tags.push(tag)
    else this.curTags.push(tag)
  }

  private feedText(text: string, out: SpokenUnit[]): void {
    for (const ch of text) {
      const space = /\s/.test(ch)
      if (!space && this.ready) out.push(this.release())
      if (space && this.atBoundary(ch === '\n')) {
        this.ready = { text: clean(this.cur), tags: this.curTags }
        this.cur = ''
        this.curTags = []
        continue
      }
      if (space && !this.cur) continue
      this.cur += ch
    }
  }

  /** True when a space or a newline now ends a sentence. */
  private atBoundary(newline: boolean): boolean {
    const text = this.cur.trimEnd()
    if (!text) return false
    if (newline) return clean(text).length > 0
    const minimum = this.spoken ? MIN_SENTENCE_CHARS : MIN_FIRST_SENTENCE_CHARS
    if (clean(text).length < minimum) return false
    if (TERMINATOR.test(text)) return !ABBREVIATION.test(text)
    return text.length > SOFT_BREAK_CHARS && /[,;:]$/.test(text)
  }
}
