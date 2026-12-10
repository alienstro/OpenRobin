/**
 * Step-by-step walkthroughs. The model gives a plan (a title and up to 15 goals). The app asks
 * the model again for each step, on a fresh screenshot, because the screen changes after each
 * click. This file holds the state machine and the rules that decide when a step is done.
 * It has no Electron imports, so the unit tests can run it.
 */

export const MAX_STEPS = 15
const MAX_TITLE_CHARS = 60
const MAX_GOAL_CHARS = 100

export interface Plan {
  title: string
  /** One goal for each step, in order. */
  goals: string[]
}

/** Parse the body of a WALKTHROUGH tag: `Title|goal one|goal two`. */
export function parsePlan(body: string): Plan | null {
  const parts = body
    .split('|')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const title = parts[0]?.slice(0, MAX_TITLE_CHARS).trim()
  const goals = parts.slice(1, 1 + MAX_STEPS).map((g) => g.slice(0, MAX_GOAL_CHARS).trim())
  // A plan with one step is only an answer. It does not need a walkthrough.
  if (!title || goals.length < 2) return null
  return { title, goals }
}

export type WalkState =
  | { phase: 'idle' }
  /** The app waits for the model to describe step `index` (0-based). */
  | { phase: 'asking'; plan: Plan; index: number }
  /** A step is on the screen. */
  | { phase: 'showing'; plan: Plan; index: number; caption: string }
  | { phase: 'done'; reason: 'finished' | 'stopped' | 'failed'; plan: Plan }

export type WalkEvent =
  | { type: 'start'; plan: Plan }
  | { type: 'step-ready'; caption: string }
  /** The user did the step (click, "Next" pill, or "next" by voice). */
  | { type: 'next' }
  /** The model says that the screen already shows the end of this step. */
  | { type: 'skip' }
  /** The model says that the whole task is done. */
  | { type: 'finish' }
  | { type: 'stop' }
  | { type: 'fail' }

export const IDLE: WalkState = { phase: 'idle' }

export const isActive = (s: WalkState): s is Extract<WalkState, { phase: 'asking' | 'showing' }> =>
  s.phase === 'asking' || s.phase === 'showing'

/** The next state. An event that does not fit the state changes nothing. */
export function reduce(s: WalkState, e: WalkEvent): WalkState {
  if (e.type === 'start') return { phase: 'asking', plan: e.plan, index: 0 }
  if (!isActive(s)) return s
  switch (e.type) {
    case 'step-ready':
      return s.phase === 'asking'
        ? { phase: 'showing', plan: s.plan, index: s.index, caption: e.caption }
        : s
    case 'next':
      return s.phase === 'showing' ? advance(s) : s
    case 'skip':
      return s.phase === 'asking' ? advance(s) : s
    case 'finish':
      return { phase: 'done', reason: 'finished', plan: s.plan }
    case 'stop':
      return { phase: 'done', reason: 'stopped', plan: s.plan }
    case 'fail':
      return { phase: 'done', reason: 'failed', plan: s.plan }
  }
}

function advance(s: Extract<WalkState, { phase: 'asking' | 'showing' }>): WalkState {
  const index = s.index + 1
  if (index >= s.plan.goals.length) return { phase: 'done', reason: 'finished', plan: s.plan }
  return { phase: 'asking', plan: s.plan, index }
}

const NEXT_WORDS = new Set([
  'next',
  'next step',
  'done',
  'i did it',
  'did it',
  'okay next',
  'ok next',
  'continue',
  'go on',
  'go ahead',
  'got it',
  'finished',
  'i am done',
  'im done'
])
const STOP_WORDS = new Set([
  'stop',
  'cancel',
  'end',
  'quit',
  'exit',
  'stop it',
  'never mind',
  'nevermind',
  'that is enough',
  'thats enough',
  'stop walkthrough',
  'stop the walkthrough'
])

/** A short spoken command in a form to compare: lower case, letters only, no "robin" or "please". */
export function spokenPhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z\s']/g, ' ')
    .replace(/'/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(please|ok|okay|hey robin|robin)\s+(?=\w)/, '')
}

/**
 * Read a short spoken command during a walkthrough. Only the whole phrase counts, so "next to
 * the save button, what is that?" stays a question.
 */
export function walkIntent(text: string): 'next' | 'stop' | null {
  const t = spokenPhrase(text)
  if (NEXT_WORDS.has(t)) return 'next'
  if (STOP_WORDS.has(t)) return 'stop'
  return null
}

/** What the watcher sees in one frame. */
export interface WatchSample {
  /** The pointer is inside the hit area of the target. */
  pointerInside: boolean
  /** The picture of the target is gone from the frame. */
  targetGone: boolean
  /** Share of the pixels that changed since the step began (0 to 1). */
  changed: number
}

/** A change of this share of the frame counts as "the screen reacted". */
export const REACT_SHARE = 0.04
/** The pointer must have been inside the target this recently. */
export const INSIDE_MS = 4000
/** The screen must react in this many frames in a row. A hover glow lasts one frame or less. */
export const CONFIRM_FRAMES = 2

/**
 * Wayland gives apps no click events, so the watcher infers a click. The user clicked if the
 * pointer was on the target and then the screen reacted (the target went away, or a large part of
 * the frame changed) in two frames in a row. A hover highlight changes a few pixels only.
 */
export class ClickWatcher {
  private insideAt = -Infinity
  private streak = 0

  /** Returns true when the step looks done. */
  sample(s: WatchSample, now: number): boolean {
    if (s.pointerInside) this.insideAt = now
    const reacted = s.targetGone || s.changed >= REACT_SHARE
    this.streak = reacted ? this.streak + 1 : 0
    return this.streak >= CONFIRM_FRAMES && now - this.insideAt <= INSIDE_MS
  }

  /** A real click event (X11, macOS): done at once if the pointer is on the target. */
  click(inside: boolean): boolean {
    return inside
  }

  reset(): void {
    this.insideAt = -Infinity
    this.streak = 0
  }
}
