/**
 * The scheduler: once a minute it checks the routines and the morning suggestions.
 * A routine runs as an agent job, so each action needs a yes, and no answer counts as Deny.
 * It never starts a job while another job runs. Design: docs/routines.md.
 */
import { dayKey, MORNING_ID, pickDue, type Routine } from '../../shared/routines'
import { isJobRunning, startJob } from '../agent'
import { answerActive } from '../loop'
import { panelInUse, pillsShown } from '../panel'
import { getApiKey } from '../keystore'
import { log } from '../log'
import { getSettings } from '../settings-store'
import { showMorning } from './morning'
import { getLastRun, getRoutines, markRun } from './store'

const TICK_MS = 60_000
/** A routine "on app start" waits this long, so the app and the key are ready. */
const STARTUP_DELAY_MS = 20_000

let timer: NodeJS.Timeout | undefined
const startupDone = new Set<string>()

export function startScheduler(): void {
  clearInterval(timer)
  timer = setInterval(() => void tick(new Date()), TICK_MS)
  setTimeout(() => void tick(new Date()), STARTUP_DELAY_MS)
}

export const stopScheduler = (): void => clearInterval(timer)

/** A startup routine that the user saves now does not run before the next app start. */
export const markStartupDone = (id: string): void => void startupDone.add(id)

/**
 * A job, an answer (a run or a recording) or the panel (a question box, a walkthrough, an agent
 * card or the pills) owns the screen. Then the run waits: `startJob` would stop the answer (S5).
 */
export const screenBusy = (): boolean =>
  isJobRunning() || answerActive() || panelInUse() || pillsShown()
const blocked = (): boolean => !getApiKey() || screenBusy()

/** A slow model call must not let the next check start a second run. */
let ticking = false

export async function tick(now: Date): Promise<void> {
  // The welcome tour comes first: no screenshot goes to a model before the user chose to start.
  if (ticking || blocked() || !getSettings().onboardingDone) return
  ticking = true
  try {
    await runDue(now)
  } finally {
    ticking = false
  }
}

async function runDue(now: Date): Promise<void> {
  const s = getSettings()
  const due = pickDue({
    now,
    morning: { enabled: s.morningEnabled, time: s.morningTime },
    routines: getRoutines(),
    lastRun: getLastRun,
    startupDone
  })
  if (!due) return
  if (due.kind === 'morning') {
    await markRun(MORNING_ID, due.day)
    log('routines', 'morning suggestions start')
    await showMorning(undefined, screenBusy)
    return
  }
  startupDone.add(due.routine.id)
  await runRoutine(due.routine, { day: due.day })
}

/**
 * Start one routine. It is an agent job with the name of the routine. Returns an error text.
 * A scheduled run marks the day before the start, so a crash cannot run it twice. A refused
 * start clears the mark. A manual run ("Run now") never marks the day (review S7).
 */
export async function runRoutine(
  r: Routine,
  opts: { manual?: boolean; day?: string } = {}
): Promise<string | null> {
  const before = getLastRun(r.id)
  if (!opts.manual) await markRun(r.id, opts.day ?? dayKey(new Date()))
  log('routines', 'run', r.id)
  const err = await startJob(r.prompt, r.name)
  if (err) {
    log('routines', 'not started:', err)
    if (!opts.manual) await markRun(r.id, before)
  }
  return err
}
