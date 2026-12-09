/**
 * The agent controller: starts a job, shows the approval prompt and the "in control" state,
 * watches for a take back, and keeps the history. The loop itself is in job.ts.
 * Design and limits: docs/agent.md.
 */
import { app, screen } from 'electron'
import { join } from 'node:path'
import { AppError } from '../../shared/errors'
import { describeAction, type ResolvedAction } from '../../shared/agent-action'
import { ApprovalGate, canGrantForJob, type Decision } from '../../shared/agent-gate'
import { resolveAction } from '../../shared/agent-resolve'
import {
  cardStep,
  failedEarly,
  jobTitle,
  stoppedByQuit,
  type JobRecord,
  type StopReason
} from '../../shared/agent-job'
import type { AgentCardAction, AnnotationItem, JobsSnapshot } from '../../shared/ipc'
import { captureForModel } from '../capture'
import { getLastPointer } from '../cursor'
import { getApiKey } from '../keystore'
import { hasAccessibility } from '../mac-permissions'
import { within } from '../quit'
import { log } from '../log'
import { sendAnnotations, sendBubble, sendControl } from '../overlay'
import { closePanel, showAgentCard } from '../panel'
import { getSettings } from '../settings-store'
import { client } from '../loop'
import { JobHistory } from './history'
import type { InputBackend } from './input'
import { NutInput } from './input-nut'
import { PortalInput } from './input-portal'
import { hideJobsWindow, openJobsWindow, pushJobs, registerJobsIpc } from './jobs-window'
import { JobRunner, type BrowserBackend } from './job'
import { McpSession } from '../mcp/manager'
import { getBrowserLink } from '../browser'
import { getServers } from '../mcp/store'
import { t, type MessageKey } from '../../shared/i18n'
import { voice } from '../voice'
import { canWatchPointer, startTakeBack, type TakeBack } from './takeback'

const isWayland = process.env['XDG_SESSION_TYPE'] === 'wayland'
/** A prompt that nobody answers counts as "Deny". */
const APPROVAL_TIMEOUT_MS = 90_000
/** The card must be off the screen this long before the screenshot. */
const CARD_GONE_MS = 160
/** Ids of the drawings of the agent. The ids of the answers are lower. */
const DRAW_ID = 2_000_000
/** The pointer feed is late. After a click of the user, wait before the mouse watch starts. */
const ARM_DELAY_MS = 500
/** A tool call can hold long arguments, so the reply may need more than a screen action. */
const REPLY_MAX_TOKENS = 900

const QUIT_CLOSE_MS = 2000

let history = new JobHistory('')
let runner: JobRunner | null = null
let takeBack: TakeBack | null = null
let mcp: McpSession | null = null
let current: JobRecord | null = null
/** The limits of the running job. The card must not read the live settings. */
let limits = { maxSteps: 0 }
/** Resolves when the running job has ended and its record is saved. */
let ended: Promise<void> = Promise.resolve()
let takeBackEnded: Promise<void> = Promise.resolve()
/** The state line of the card. */
let line = ''
let hint = ''
let armTimer: NodeJS.Timeout | undefined
let pendingDecision: ((d: AgentCardAction) => void) | null = null
/** The action that waits for the user, for the jobs window (issue 31). */
let asking: JobsSnapshot['approve'] = null
let onActivity: (label: string | null) => void = () => undefined
let interrupt: () => void = () => undefined

/** No browser link (the server did not start): every page action fails with a clear text. */
const offlineBrowser: BrowserBackend = {
  connected: () => false,
  read: () => Promise.reject(new Error('No browser link.')),
  element: () => null,
  click: () => Promise.reject(new Error('No browser link.')),
  type: () => Promise.reject(new Error('No browser link.')),
  go: () => Promise.reject(new Error('No browser link.'))
}

export const isJobRunning = (): boolean => runner !== null
/** True while an action waits for the answer of the user. */
export const isAsking = (): boolean => pendingDecision !== null

export function initAgent(deps: {
  onActivity: (label: string | null) => void
  /** Stop the voice and the drawings of an answer before a job starts. */
  stopAnswers: () => void
}): void {
  onActivity = deps.onActivity
  interrupt = deps.stopAnswers
  history = new JobHistory(join(app.getPath('userData'), 'agent-jobs.json'))
  void history.load().then(pushState)
  registerJobsIpc({
    snapshot,
    start: (task) => startJob(task),
    stop: () => stopJob('button'),
    clearHistory: () => {
      history.clear()
      pushState()
    },
    // The same answer as a click in the panel. The jobs window then hides, as at the start of a
    // job, so that it cannot catch the typing of the agent.
    answer: (action) => {
      if (asking?.keys) return
      hideJobsWindow()
      onAgentCard(action)
    }
  })
}

/** A click on a button of the agent card. */
export function onAgentCard(action: AgentCardAction): void {
  if (action === 'stop') return stopJob('button')
  pendingDecision?.(action)
}

export function stopJob(reason: StopReason): void {
  runner?.stop(reason)
}

/** Quit path: stop the job and close the MCP servers. A slow server gets 2 seconds. */
export async function shutdownAgent(): Promise<void> {
  stopJob('quit')
  const m = mcp
  mcp = null
  // The job must end, and its record must show "stopped", before the app closes (issue 7, N6).
  await within(
    ended.then(() => Promise.all([takeBackEnded, m?.close()])).then(() => history.flush()),
    QUIT_CLOSE_MS
  )
  // The job may still wait for a permission dialog, so it has not saved its own end. Save it here.
  if (current) {
    history.put(stoppedByQuit(current, Date.now()))
    await history.flush()
  }
}

export { openJobsWindow }

function makeInput(): InputBackend {
  if (isWayland) return new PortalInput(join(app.getPath('userData'), 'agent-portal.json'))
  return new NutInput({
    ensurePermission: async () => {
      if (process.platform === 'darwin' && !hasAccessibility(true)) {
        throw new Error(
          'OpenRobin needs the Accessibility permission to control the mouse and keyboard. Allow it in System Settings › Privacy & Security › Accessibility, then try again.'
        )
      }
    },
    // X11 uses scaled pixels. macOS uses the same logical points as Electron.
    toNative: (p) => (process.platform === 'linux' ? screen.dipToScreenPoint(p) : p),
    meta: process.platform === 'darwin' ? 'command' : 'super'
  })
}

/** The reason why a job cannot start now, or ''. */
function blockedReason(): string {
  if (!getApiKey()) return t('agent.needsKey')
  if (runner) return t('agent.jobRunning')
  if (!canWatchPointer()) {
    return t('agent.noPointer')
  }
  return ''
}

function snapshot(): JobsSnapshot {
  const blocked = blockedReason()
  return {
    current,
    // The running job shows in "Now", not in the history.
    history: history.list().filter((j) => j.id !== current?.id),
    ready: blocked === '',
    blocked: runner ? '' : blocked,
    backend: isWayland ? 'xdg-desktop-portal RemoteDesktop' : 'libnut',
    hint: runner ? hint : '',
    approve: runner ? asking : null
  }
}

/** Tell the jobs window that something changed, for example that the pointer feed is ready. */
export const refreshJobs = (): void => pushState()

function pushState(): void {
  pushJobs(snapshot())
}

function card(text: string, approve?: ResolvedAction): void {
  line = text
  if (!runner || !current) return
  const done = current.steps.length
  showAgentCard({
    task: jobTitle(current),
    step: cardStep(done, limits.maxSteps),
    maxSteps: limits.maxSteps,
    line: text,
    hint,
    ...(approve
      ? { approve: { action: describeAction(approve), canJob: canGrantForJob(approve) } }
      : {})
  })
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('stopped'))
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), reject(new Error('stopped'))), {
      once: true
    })
  })

/** Start a job. Resolves to an error text for the user, or null when the job runs. */
export async function startJob(task: string, routine?: string): Promise<string | null> {
  const blocked = blockedReason()
  if (blocked) return blocked
  const settings = getSettings()
  interrupt()
  const input = makeInput()
  const session = new McpSession(getServers())
  let watchRef: TakeBack | null = null
  const armLater = (): void => {
    watchRef?.watch.pause()
    clearTimeout(armTimer)
    armTimer = setTimeout(() => {
      watchRef?.watch.arm(getLastPointer(), Date.now())
      log('agent', 'mouse watch armed at', getLastPointer())
    }, ARM_DELAY_MS)
  }
  limits = { maxSteps: settings.agentMaxSteps }
  const job: JobRunner = new JobRunner(
    task,
    routine,
    {
      maxSteps: settings.agentMaxSteps,
      maxTokens: settings.agentMaxTokens,
      maxCostUsd: settings.agentMaxCostUsd
    },
    {
      input,
      tools: session,
      browser: getBrowserLink() ?? offlineBrowser,
      now: Date.now,
      sleep,
      language: () => voice().answerLanguage,
      gate: new ApprovalGate(
        (a, signal) => askUser(a, signal),
        () => getSettings().agentAlwaysAllow
      ),
      capture: async (signal) => {
        line = t('agent.lookingAtScreen')
        card(line)
        // The card and the red frame must not show in the screenshot.
        closePanel()
        sendControl({ on: false, hint: '' })
        await sleep(CARD_GONE_MS, signal)
        try {
          return await captureForModel(join(app.getPath('userData'), 'captures'), getLastPointer())
        } catch (e) {
          throw new AppError('capture', (e as Error).message, 'capture')
        } finally {
          if (!signal.aborted) {
            sendControl({ on: true, hint })
            card('Thinking…')
          }
        }
      },
      ask: (messages, signal) =>
        client.chat(getSettings().chatModel, messages, { signal, maxTokens: REPLY_MAX_TOKENS }),
      resolve: (a, screens) => {
        const origins = new Map(
          screen.getAllDisplays().map((d) => [d.id, { x: d.bounds.x, y: d.bounds.y }] as const)
        )
        return resolveAction(a, screens, origins)
      },
      ready: () => armLater(),
      beforeApproval: (a) => {
        watchRef?.watch.pause()
        if (a.displayId !== undefined && a.local) {
          const ring: AnnotationItem = {
            id: DRAW_ID,
            displayId: a.displayId,
            shape: { kind: 'ring', x: a.local.x, y: a.local.y },
            label: describeAction(a),
            holdMs: null
          }
          sendAnnotations([ring])
        }
      },
      afterApproval: (allowed) => {
        sendAnnotations(null)
        pendingDecision = null
        // The pointer may be on a button of the prompt now. Watch from where it rests.
        armLater()
        card(allowed ? t('agent.working') : t('agent.waitingNext'))
      },
      expectPointer: (p) => watchRef?.watch.expect(p, Date.now()),
      onChange: (rec) => {
        current = rec
        if (rec.endedAt === undefined) pushState()
      }
    }
  )
  runner = job
  mcp = session
  current = job.record
  history.put(current)
  onActivity(t('tray.agentWorking'))
  hideJobsWindow()

  // Esc and the mouse watch start before the first action. A new Wayland session may ask once.
  try {
    takeBack = await startTakeBack(isWayland, (why) => stopJob(why))
    watchRef = takeBack
  } catch (e) {
    return finishEarly(t('agent.watchFailed', { error: (e as Error).message }))
  }
  hint = takeBack.channels.includes('Esc') ? t('agent.hintEsc') : t('agent.hintMouse')
  sendControl({ on: true, hint })
  card(t('agent.waitingPermission'))
  pushState()
  ended = job
    .run()
    .then(finish, (e: Error) => finish(failedEarly(job.record, e.message, Date.now())))
  return null
}

function finishEarly(message: string): string {
  void mcp?.close()
  mcp = null
  clearTimeout(armTimer)
  // The start record must not stay as "starting" in the history.
  if (current) history.put(failedEarly(current, message, Date.now()))
  runner = null
  current = null
  takeBackEnded = takeBack?.end() ?? Promise.resolve()
  takeBack = null
  sendControl({ on: false, hint: '' })
  closePanel()
  onActivity(null)
  pushState()
  return message
}

/** Ask the user. Resolves to the choice. The gate also races it against a stop. */
function askUser(a: ResolvedAction, signal: AbortSignal): Promise<Decision> {
  return new Promise<Decision>((resolve) => {
    const timer = setTimeout(() => done('deny'), APPROVAL_TIMEOUT_MS)
    const done = (d: AgentCardAction): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      pendingDecision = null
      asking = null
      pushState()
      resolve(d === 'stop' ? 'deny' : d)
    }
    const onAbort = (): void => done('deny')
    signal.addEventListener('abort', onAbort, { once: true })
    pendingDecision = done
    asking = {
      action: describeAction(a),
      canJob: canGrantForJob(a),
      keys: a.kind === 'type' || a.kind === 'key'
    }
    card(t('agent.waitingAnswer'), a)
    pushState()
  })
}

function finish(rec: JobRecord): void {
  void mcp?.close()
  mcp = null
  clearTimeout(armTimer)
  current = null
  runner = null
  history.put(rec)
  takeBackEnded = takeBack?.end() ?? Promise.resolve()
  takeBack = null
  pendingDecision = null
  sendControl({ on: false, hint: '' })
  sendAnnotations(null)
  closePanel()
  onActivity(null)
  log('agent', 'job ended', rec.status, `${rec.steps.length} steps`, `${rec.tokens} tokens`)
  sendBubble({
    text: `${t(LABEL[rec.status])}: ${rec.reason ?? ''}`.trim(),
    // Only a failure is red. A stop, a limit or a denial is the user's choice.
    kind: rec.status === 'failed' ? 'error' : 'info',
    ttlMs: 7000
  })
  pushState()
}

const LABEL = {
  starting: 'agent.status.starting',
  running: 'agent.status.running',
  done: 'agent.status.done',
  failed: 'agent.status.failed',
  stopped: 'agent.status.stopped',
  limit: 'agent.status.limit'
} as const satisfies Record<JobRecord['status'], MessageKey>
