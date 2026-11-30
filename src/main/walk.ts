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

export interface WalkDeps {
  capture(): Promise<ModelShots>
  /** Stream one reply, speak it, run its tags. Step shapes have no fade timer. */
  runReply(
    messages: ChatMessage[],
    shots: ModelShots,
    ctl: AbortController,
    mode: 'step'
  ): Promise<ReplyOutcome>
  memory(query: string): Promise<string | null>
  fail(e: unknown): void
}

let deps: WalkDeps | null = null
let state: WalkState = IDLE
let said: string[] = []
let markers: AnnotationItem[] = []
let ctl: AbortController | null = null
let caption = ''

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
  for (const m of markers) untrack(m.id)
  if (markers.length > 0) sendAnnotations(null)
  markers = []
}

/** Show the card and the marker again after a side question took the screen for a while. */
export function resumeWalk(): void {
  if (!isActive(state)) return
  card(state.phase === 'asking', caption)
  if (markers.length > 0) {
    sendAnnotations(markers.map((m) => ({ ...m, shape: currentShape(m.id) ?? m.shape })))
  }
}

/** Start a walkthrough from the plan of a model reply. */
export async function startWalk(plan: Plan): Promise<void> {
  endWalk()
  said = []
  caption = 'Looking at your screen…'
  log('walk', 'start', plan.title, `${plan.goals.length} steps`)
  dispatch({ type: 'start', plan })
  await runStep()
}

async function runStep(): Promise<void> {
  const s = state
  if (s.phase !== 'asking' || !deps) return
  const my = new AbortController()
  ctl = my
  clearMarkers()
  caption = s.plan.goals[s.index] ?? ''
  card(true, caption)
  try {
    const shots = await deps.capture()
    if (my.signal.aborted || state !== s) return
    const memory = await deps.memory(s.plan.title)
    const messages = buildStepMessages({ plan: s.plan, index: s.index, said }, shots.screens, {
      memory
    })
    const out = await deps.runReply(messages, shots, my, 'step')
    if (my.signal.aborted || state !== s) return
    const p = out.parser
    if (p.allDone) {
      dispatch({ type: 'finish' })
      return endWalk(true)
    }
    if (p.skip) {
      log('walk', 'step already done', s.index + 1)
      dispatch({ type: 'skip' })
      return phase() === 'done' ? endWalk(true) : runStep()
    }
    caption = p.spoken || s.plan.goals[s.index] || ''
    said.push(caption)
    dispatch({ type: 'step-ready', caption })
    markers = out.items
    card(false, caption)
    const first = markers[0]
    if (first) watchStep(first.id, () => advance('click'))
  } catch (e) {
    if (my.signal.aborted) return
    dispatch({ type: 'fail' })
    endWalk()
    deps.fail(e)
  }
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
  sendBubble({ text: 'Okay, I stopped the walkthrough.', kind: 'info', ttlMs: 3000 })
}

/** Remove the card and the marker, and forget the walkthrough. `finished` shows a short thanks. */
export function endWalk(finished = false): void {
  ctl?.abort()
  ctl = null
  clearMarkers()
  if (walkCardShown()) closePanel()
  if (finished) sendBubble({ text: 'All steps done.', kind: 'info', ttlMs: 3500 })
  state = IDLE
  said = []
  caption = ''
}
