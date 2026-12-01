/**
 * Runs a walkthrough: one step at a time. For each step it takes a fresh screenshot, asks the
 * model for one sentence and one marker, shows the step card, and waits until the user did the
 * step. The pure rules are in shared/walkthrough.ts. The protocol is in docs/walkthrough.md.
 */
import type { ReplyParser } from '../shared/reply'
import type { AnnotationItem, WalkAction } from '../shared/ipc'
import {
  IDLE,
  isActive,
  reduce,
  type Plan,
  type WalkEvent,
  type WalkState
} from '../shared/walkthrough'
import type { ChatMessage } from './openrouter'
import type { ModelShots } from './capture'
import { log } from './log'
import { t } from '../shared/i18n'
import { sendAnnotations, sendBubble } from './overlay'
import { closePanel, showWalkCard, walkCardShown } from './panel'
import { buildStepMessages, type WalkContext } from './prompt'
import { currentShape, stopWatchingStep, untrack, watchStep } from './tracker'

export interface ReplyOutcome {
  parser: ReplyParser
  /** A voice problem, or null. */
  problem: string | null
  /** The shapes that the reply drew. */
  items: AnnotationItem[]
}

/** Callbacks of a reply: the text is complete (the voice may still talk), shapes were drawn. */
export interface ReplyHooks {
  onText?: (parser: ReplyParser) => void
  onItems?: (items: AnnotationItem[]) => void
}

export interface WalkDeps {
  capture(): Promise<ModelShots>
  /** Stream one reply, speak it, run its tags. Step shapes have no fade timer. */
  runReply(
    messages: ChatMessage[],
    shots: ModelShots,
    ctl: AbortController,
    mode: 'step',
    hooks: ReplyHooks
  ): Promise<ReplyOutcome>
  memory(query: string): Promise<string | null>
  /** The English name of the language of the answer, or undefined for English. */
  language?(): string | undefined
  fail(e: unknown): void
}

let deps: WalkDeps | null = null
let state: WalkState = IDLE
let said: string[] = []
let markers: AnnotationItem[] = []
let ctl: AbortController | null = null
let caption = ''
/** A question interrupted the step before it showed: ask for it again when the question ends. */
let needsRerun = false
/** The watcher runs for the marker of the step. */
let watching = false

export function initWalk(d: WalkDeps): void {
  deps = d
}

export const isWalking = (): boolean => isActive(state)

/** The ids of the marker of the step on the screen, so that other code keeps them. */
export const walkMarkerIds = (): number[] => markers.map((m) => m.id)

/** Describes the step for a side question. Null when no walkthrough runs. */
export function walkContext(): WalkContext | null {
  if (!isActive(state)) return null
  return {
    title: state.plan.title,
    step: state.index + 1,
    total: state.plan.goals.length,
    goal: state.plan.goals[state.index] ?? ''
  }
}

/** The phase now. A function call, so TypeScript does not keep an old narrowing. */
const phase = (): WalkState['phase'] => state.phase

function dispatch(e: WalkEvent): void {
  state = reduce(state, e)
}

function card(busy: boolean, text: string): void {
  if (!isActive(state)) return
  showWalkCard({
    title: state.plan.title,
    step: state.index + 1,
    total: state.plan.goals.length,
    caption: text,
    busy
  })
}

function clearMarkers(): void {
  stopWatchingStep()
  watching = false
  for (const m of markers) untrack(m.id)
  if (markers.length > 0) sendAnnotations(null)
  markers = []
}

/** Show the card and the marker again after a side question took the screen for a while. */
export function resumeWalk(): void {
  if (!isActive(state)) return
  if (needsRerun && state.phase === 'asking') {
    void runStep()
    return
  }
  card(state.phase === 'asking', caption)
  if (markers.length > 0) {
    sendAnnotations(markers.map((m) => ({ ...m, shape: currentShape(m.id) ?? m.shape })))
  }
}

/** Start a walkthrough from the plan of a model reply. */
export async function startWalk(plan: Plan): Promise<void> {
  endWalk()
  said = []
  caption = t('walk.lookingAtScreen')
  log('walk', 'start', plan.title, `${plan.goals.length} steps`)
  dispatch({ type: 'start', plan })
  await runStep()
}

async function runStep(): Promise<void> {
  const s = state
  if (s.phase !== 'asking' || !deps) return
  // A voice that still talks about the step before must stop.
  ctl?.abort()
  const my = new AbortController()
  ctl = my
  needsRerun = false
  clearMarkers()
  caption = s.plan.goals[s.index] ?? ''
  card(true, caption)
  // The step is live when its text is in: Next works, and the watcher starts when the marker is
  // drawn. The voice can still talk then.
  let after: 'finish' | 'skip' | null = null
  // This run is old when the user went to another step, or the walkthrough ended.
  const stale = (): boolean => my.signal.aborted || ctl !== my
  const watch = (): void => {
    const first = markers[0]
    if (phase() === 'showing' && first && !watching) {
      watching = true
      watchStep(first.id, () => advance('click'))
    }
  }
  try {
    const shots = await deps.capture()
    if (stale() || state !== s) return
    const memory = await deps.memory(s.plan.title)
    const messages = buildStepMessages({ plan: s.plan, index: s.index, said }, shots.screens, {
      memory,
      language: deps.language?.()
    })
    await deps.runReply(messages, shots, my, 'step', {
      onItems: (items) => {
        if (stale()) return
        markers.push(...items)
        watch()
      },
      onText: (p) => {
        if (stale() || state !== s) return
        if (p.allDone) after = 'finish'
        else if (p.skip) after = 'skip'
        else {
          caption = p.spoken || s.plan.goals[s.index] || ''
          said.push(caption)
          dispatch({ type: 'step-ready', caption })
          card(false, caption)
          watch()
        }
      }
    })
    if (my.signal.aborted) {
      // A question interrupted the step before it showed. `resumeWalk` asks for it again.
      if (state === s && phase() === 'asking') needsRerun = true
      return
    }
    if (ctl !== my) return
    if (after === 'finish') {
      dispatch({ type: 'finish' })
      return endWalk(true)
    }
    if (after === 'skip') {
      log('walk', 'step already done', s.index + 1)
      dispatch({ type: 'skip' })
      return phase() === 'done' ? endWalk(true) : runStep()
    }
  } catch (e) {
    if (my.signal.aborted) {
      if (state === s && phase() === 'asking') needsRerun = true
      return
    }
    dispatch({ type: 'fail' })
    endWalk()
    deps.fail(e)
  }
}

/** A question or the push-to-talk key stops the voice of the step. The walkthrough goes on. */
export function interruptWalk(): void {
  if (isActive(state)) ctl?.abort()
}

/** The user did the step. `source` is for the log. */
export function advance(source: 'click' | 'button' | 'voice'): void {
  if (state.phase !== 'showing') return
  log('walk', 'next', source, state.index + 1)
  stopWatchingStep()
  dispatch({ type: 'next' })
  if (phase() === 'done') return endWalk(true)
  void runStep()
}

export function onWalkAction(a: WalkAction): void {
  if (a === 'next') advance('button')
  else stopWalk()
}

/** The user said stop, or pressed Stop. */
export function stopWalk(): void {
  if (!isActive(state)) return
  dispatch({ type: 'stop' })
  endWalk()
  sendBubble({ text: t('walk.stopped'), kind: 'info', ttlMs: 3000 })
}

/** Remove the card and the marker, and forget the walkthrough. `finished` shows a short thanks. */
export function endWalk(finished = false): void {
  ctl?.abort()
  ctl = null
  clearMarkers()
  if (walkCardShown()) closePanel()
  if (finished) sendBubble({ text: t('walk.done'), kind: 'info', ttlMs: 3500 })
  state = IDLE
  said = []
  caption = ''
  needsRerun = false
}
