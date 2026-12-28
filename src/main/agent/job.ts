/**
 * One agent job: a step loop of screenshot -> model -> action. The loop has no Electron imports.
 * Every dependency is passed in, so the unit tests can run the loop with fakes.
 * Rules (see docs/agent.md): no action runs before the approval gate says yes, a stop
 * ends the job at once, and a job has a step cap and a token cap.
 */
import { randomUUID } from 'node:crypto'
import {
  describeAction,
  isEnd,
  parseAgentReply,
  REPLY_HELP,
  ReplyError,
  sensitiveReason,
  type AgentAction,
  type ResolvedAction
} from '../../shared/agent-action'
import { directSite } from '../../shared/agent-command'
import type { ApprovalGate } from '../../shared/agent-gate'
import type { AppId, DirectCommand } from '../../shared/agent-direct'
import type { ScreenInfo, ScreenShot } from '../../shared/annotations'
import type { ChatMessage } from '../openrouter'
import {
  type JobLimits,
  type JobStatus,
  type JobRecord,
  type StepOutcome,
  type StopReason
} from '../../shared/agent-job'
import { describeSnapshot, type PageElement, type PageSnapshot } from '../../shared/browser'
import { resultText, type McpToolInfo } from '../../shared/mcp'
import type { InputBackend } from './input'
import { buildAgentMessages } from './prompt'
import { t, type MessageKey } from '../../shared/i18n'

/** The agent waits this long after an action, so the screen can change. */
const SETTLE_AFTER_ACTION_MS = 600
const MAX_BAD_REPLIES = 2
const MAX_DENIALS_IN_A_ROW = 3
/** The count for one screenshot, and the cap of the reply, when OpenRouter sends no usage. */
const TOKENS_PER_IMAGE = 1600
const REPLY_TOKEN_CAP = 900

/**
 * A safe count for a step when the provider sends no usage: the text, the images and the full
 * reply cap. It lets the token cap hold (review S5).
 */
export function estimateStepTokens(messages: ChatMessage[]): number {
  let n = REPLY_TOKEN_CAP
  for (const m of messages) {
    if (typeof m.content === 'string') n += Math.ceil(m.content.length / 4)
    else {
      for (const part of m.content) {
        n += part.type === 'image_url' ? TOKENS_PER_IMAGE : Math.ceil(part.text.length / 4)
      }
    }
  }
  return n
}

/** Resolve with the promise, or reject when the signal aborts first. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error('stopped'))
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

type PageAction = Extract<
  AgentAction,
  { kind: 'page_read' | 'page_click' | 'page_type' | 'page_go' }
>
const isPage = (a: AgentAction): a is PageAction => a.kind.startsWith('page_')

const STOP_KEY = {
  button: 'job.stop.button',
  esc: 'job.stop.esc',
  mouse: 'job.stop.mouse',
  tray: 'job.stop.tray',
  hotkey: 'job.stop.hotkey',
  quit: 'job.stop.quit'
} as const satisfies Record<StopReason, MessageKey>

/** The connected MCP servers (docs/mcp.md). The tool list comes from the servers, not the model. */
export interface ToolBackend {
  /** Connect to the servers. This starts the commands. The job calls it once, when it starts. */
  open(): Promise<void>
  list(): McpToolInfo[]
  /**
   * Call one tool. `isError` is the error mark of the server. It rejects on a transport error, a
   * timeout or an abort. All of that text comes from outside: it is data, never a note of the app.
   */
  call(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ text: string; isError: boolean }>
}

/** The browser extension (docs/browser-extension.md). All text that it returns is untrusted data. */
export interface BrowserBackend {
  connected(): boolean
  /** Read the page of the active tab. The backend keeps the snapshot for `element`. */
  read(signal: AbortSignal): Promise<PageSnapshot>
  /** The element of the last read, with the address of its page. Null: read the page again. */
  element(ref: number): { element: PageElement; url: string } | null
  click(ref: number, signal: AbortSignal): Promise<string>
  type(ref: number, text: string, signal: AbortSignal): Promise<string>
  go(url: string, signal: AbortSignal): Promise<string>
}

/** Fixed system commands of direct commands (ADR 0021). They take no shell input. */
export interface DesktopBackend {
  openSite?(url: string): Promise<void>
  /** Start a known app. Rejects with a message for the user when the app is not there. */
  openApp(app: AppId): Promise<void>
  /** Open the search page of the query in the default browser. */
  search(query: string): Promise<void>
}

/** The job keeps this many tool results for the prompt. They are never saved. */
const KEEP_RESULTS = 3

export interface JobDeps {
  /** The English name of the language for the text that the user reads, or undefined. */
  language?(): string | undefined
  capture(signal: AbortSignal): Promise<{ screens: ScreenShot[] }>
  ask(
    messages: ChatMessage[],
    signal: AbortSignal
  ): Promise<{ text: string; tokens: number; costUsd: number | null }>
  /** Map the pixels of the model to global logical pixels. Null: the screen does not exist. */
  resolve(a: AgentAction, screens: ScreenInfo[]): ResolvedAction | null
  gate: ApprovalGate
  input: InputBackend
  tools: ToolBackend
  browser: BrowserBackend
  desktop: DesktopBackend
  /** The input session is open: the user has answered the dialogs of the system. */
  ready(): void
  /** Show the prompt state: the user may now move the mouse to the buttons. */
  beforeApproval(a: ResolvedAction): void
  /** The prompt is gone. `allowed` is the answer. The mouse watch starts from the new position. */
  afterApproval(allowed: boolean): void
  /** The agent is about to move the pointer to this spot. */
  expectPointer(at: { x: number; y: number }): void
  /** The input of an action starts (true) or ends (false). The mouse watch runs only then (ADR 0018). */
  acting(on: boolean): void
  sleep(ms: number, signal: AbortSignal): Promise<void>
  /** Called after each change of the record. The record is a copy. */
  onChange(job: JobRecord): void
  now(): number
}

export class JobRunner {
  readonly id = randomUUID()
  private readonly ctl = new AbortController()
  private stopReason: StopReason | null = null
  private readonly rec: JobRecord
  private results: { n: number; text: string }[] = []
  private step = 0
  /** False for an app or a search: those jobs never open the input session. */
  private usesInput = true

  constructor(
    task: string,
    routine: string | undefined,
    private readonly limits: JobLimits,
    private readonly deps: JobDeps
  ) {
    this.rec = {
      id: this.id,
      task,
      ...(routine ? { routine } : {}),
      startedAt: deps.now(),
      status: 'starting',
      steps: [],
      tokens: 0,
      costUsd: null
    }
  }

  /** What the user may ask next, from the last step. For the result card only: it is not saved. */
  suggestions: string[] = []

  get record(): JobRecord {
    return { ...this.rec, steps: [...this.rec.steps] }
  }

  get finished(): boolean {
    return this.rec.endedAt !== undefined
  }

  /** True after a stop. The job may still close its input session. */
  get stopped(): boolean {
    return this.ctl.signal.aborted
  }

  /** Stop the job at once: the model call, the approval prompt and the action in progress. */
  stop(reason: StopReason): void {
    if (this.finished || this.ctl.signal.aborted) return
    this.stopReason = reason
    this.ctl.abort()
  }

  /** `direct` is a direct command of the user: one fixed action, with no model (ADR 0020). */
  async run(direct?: DirectCommand): Promise<JobRecord> {
    const { signal } = this.ctl
    // An app or a search needs no input session. The Esc watch of startJob still starts (ADR 0021).
    this.usesInput = !direct || direct.action.kind === 'key'
    try {
      if (signal.aborted) return this.end('stopped', this.stopText())
      // A stop must not wait for a portal that never answers (review S4).
      if (this.usesInput) await untilAborted(this.deps.input.start(), signal)
      if (signal.aborted) return this.end('stopped', this.stopText())
      this.deps.ready()
      if (direct) return await this.runDirect(direct.action, signal)
      // A stop must also end the connection to the servers, which can be slow.
      await untilAborted(this.deps.tools.open(), signal)
      if (signal.aborted) return this.end('stopped', this.stopText())
      this.rec.status = 'running'
      this.changed()
      return await this.loop(signal)
    } catch (e) {
      if (signal.aborted) return this.end('stopped', this.stopText())
      return this.end('failed', (e as Error).message)
    } finally {
      if (this.usesInput) {
        await this.deps.input.releaseAll()
        await this.deps.input.close().catch(() => undefined)
      }
    }
  }

  /** One action through the gate. A failure ends the job: it never runs the action again. */
  private async runDirect(action: AgentAction, signal: AbortSignal): Promise<JobRecord> {
    if (this.limits.maxSteps < 1)
      return this.end('limit', t('job.limit.steps', { max: this.limits.maxSteps }))
    const over = this.overBudget()
    if (over) return this.end('limit', over)
    this.rec.status = 'running'
    this.changed()
    const label = describeAction(action)
    const { outcome, detail } = await this.act(action, [], signal, true)
    this.addStep(1, '', label, outcome, detail)
    if (signal.aborted || outcome === 'stopped') return this.end('stopped', this.stopText())
    if (outcome === 'denied') return this.end('stopped', t('job.denied', { action: label }))
    return outcome === 'ok' ? this.end('done', label) : this.end('failed', detail ?? label)
  }

  private async loop(signal: AbortSignal): Promise<JobRecord> {
    let badReplies = 0
    let denials = 0
    /** The action that the user denied in the last step, or null. */
    let denied: string | null = null
    let note: string | undefined
    for (let n = 1; ; n++) {
      if (signal.aborted) return this.end('stopped', this.stopText())
      if (n > this.limits.maxSteps) {
        return this.end('limit', t('job.limit.steps', { max: this.limits.maxSteps }))
      }
      const over = this.overBudget()
      if (over) return this.end('limit', over)

      const shots = await this.deps.capture(signal)
      if (signal.aborted) return this.end('stopped', this.stopText())
      const messages = buildAgentMessages({
        language: this.deps.language?.(),
        task: this.rec.task,
        steps: this.rec.steps,
        screens: shots.screens,
        note,
        step: n,
        maxSteps: this.limits.maxSteps,
        tools: this.deps.tools.list(),
        browser: this.deps.browser.connected(),
        results: this.results
      })
      note = undefined
      const answer = await this.deps.ask(messages, signal)
      this.rec.tokens += answer.tokens > 0 ? answer.tokens : estimateStepTokens(messages)
      if (answer.costUsd !== null) this.rec.costUsd = (this.rec.costUsd ?? 0) + answer.costUsd
      if (signal.aborted) return this.end('stopped', this.stopText())

      let reply
      try {
        reply = parseAgentReply(answer.text)
      } catch (e) {
        if (!(e instanceof ReplyError)) throw e
        if (++badReplies > MAX_BAD_REPLIES) {
          return this.end('failed', t('job.badReply'))
        }
        note = `${REPLY_HELP} (${e.message})`
        n--
        continue
      }
      badReplies = 0
      if (isEnd(reply.step)) {
        const done = reply.step.kind === 'done'
        const text = reply.step.kind === 'done' ? reply.step.summary : reply.step.reason
        if (reply.step.kind === 'done') this.suggestions = reply.step.suggest ?? []
        this.addStep(n, reply.thought, t(done ? 'job.stepDone' : 'job.stepGiveUp', { text }), 'ok')
        // The user said no, and the model gave up. That is a choice, not a failure (issue 16).
        if (!done && denied) return this.end('stopped', t('job.denied', { action: denied }))
        return this.end(done ? 'done' : 'failed', text)
      }
      this.step = n
      const { outcome, detail } = await this.act(reply.step, shots.screens, signal)
      this.addStep(n, reply.thought, describeAction(reply.step), outcome, detail)
      if (outcome === 'stopped') return this.end('stopped', this.stopText())
      denials = outcome === 'denied' ? denials + 1 : 0
      denied = outcome === 'denied' ? describeAction(reply.step) : null
      if (denials >= MAX_DENIALS_IN_A_ROW) {
        return this.end('stopped', t('job.deniedRow', { n: MAX_DENIALS_IN_A_ROW }))
      }
      if (outcome !== 'ok') note = t('job.lastFailed', { detail: detail ?? outcome })
      else if (reply.step.kind !== 'page_read') {
        await this.deps.sleep(SETTLE_AFTER_ACTION_MS, signal).catch(() => undefined)
      }
    }
  }

  /** The only place where the input backend runs. The approval gate is before it. */
  private async act(
    action: AgentAction,
    screens: ScreenInfo[],
    signal: AbortSignal,
    direct = false
  ): Promise<{ outcome: StepOutcome; detail?: string }> {
    const blocked = sensitiveReason(action)
    if (blocked) return { outcome: 'blocked', detail: t('job.neverTypes', { reason: blocked }) }
    const resolved = this.deps.resolve(action, screens)
    if (!resolved) return { outcome: 'error', detail: t('job.noScreen') }
    if (resolved.kind === 'tool') {
      // The app, not the model, says if the tool is read-only. An unknown tool never runs.
      const info = this.deps.tools
        .list()
        .find((t) => t.server === resolved.server && t.name === resolved.tool)
      if (!info) return { outcome: 'error', detail: t('job.noTool') }
      if (info.readOnly) return this.callTool(resolved, signal)
    }

    if (isPage(resolved)) {
      if (
        direct &&
        resolved.kind === 'page_go' &&
        resolved.url === directSite(this.rec.task) &&
        this.deps.desktop.openSite
      )
        return this.askAndRun(resolved, signal, true)
      const page = this.checkPage(resolved)
      if ('outcome' in page) return page
      if (page.kind === 'page_read') return this.runPage(page, signal)
      return this.askAndRun(page, signal)
    }
    return this.askAndRun(resolved, signal, direct)
  }

  /** Ask the gate, then run the action. This is the only way to an action that changes something. */
  private async askAndRun(
    resolved: ResolvedAction,
    signal: AbortSignal,
    direct = false
  ): Promise<{ outcome: StepOutcome; detail?: string }> {
    // A granted action shows no prompt, so the mouse watch stays on (review S1).
    const prompt = !this.deps.gate.covers(resolved, direct)
    if (prompt) this.deps.beforeApproval(resolved)
    let allowed = false
    try {
      allowed = await this.deps.gate.check(resolved, signal, direct)
    } finally {
      if (prompt) this.deps.afterApproval(allowed)
    }
    if (signal.aborted) return { outcome: 'stopped' }
    if (!allowed) return { outcome: 'denied', detail: t('job.userDenied') }

    if (resolved.kind === 'tool') return this.callTool(resolved, signal)
    if (direct && resolved.kind === 'page_go' && this.deps.desktop.openSite) {
      try {
        await this.deps.desktop.openSite(resolved.url)
        return { outcome: 'ok' }
      } catch {
        return { outcome: 'error', detail: t('job.browserFailed') }
      }
    }
    if (isPage(resolved)) return this.runPage(resolved, signal)
    this.deps.acting(true)
    try {
      await this.perform(resolved, signal)
      return { outcome: 'ok' }
    } catch (e) {
      if (this.usesInput) await this.deps.input.releaseAll()
      if (signal.aborted) return { outcome: 'stopped' }
      return { outcome: 'error', detail: (e as Error).message }
    } finally {
      this.deps.acting(false)
    }
  }

  /** Call a tool after the check of the read-only mark or the approval gate. */
  private async callTool(
    a: ResolvedAction & { kind: 'tool' },
    signal: AbortSignal
  ): Promise<{ outcome: StepOutcome; detail?: string }> {
    const keep = (text: string): void => this.remember(text)
    try {
      const r = await this.deps.tools.call(a.server, a.tool, a.args, signal)
      keep(r.text)
      // The text of the server goes to the model as data only: never into the history.
      if (r.isError) return { outcome: 'error', detail: t('job.toolError') }
      return { outcome: 'ok', detail: t('job.toolReturned', { n: r.text.length }) }
    } catch (e) {
      if (signal.aborted) return { outcome: 'stopped' }
      keep(`Error: ${(e as Error).message}`)
      return { outcome: 'error', detail: t('job.toolFailed') }
    }
  }

  /** Keep a text of an outside source for the next prompt. It is never saved in the history. */
  private remember(text: string): void {
    this.results = [...this.results, { n: this.step, text: resultText(text) }].slice(-KEEP_RESULTS)
  }

  /**
   * The checks of a page action before the prompt. Returns the action with the label and the page
   * that the user will see, or the outcome of a failed check. The label comes from the extension.
   */
  private checkPage(a: PageAction): PageAction | { outcome: StepOutcome; detail: string } {
    const err = (detail: string): { outcome: StepOutcome; detail: string } => ({
      outcome: 'error',
      detail
    })
    if (!this.deps.browser.connected()) return err(t('job.noBrowser'))
    if (a.kind === 'page_read' || a.kind === 'page_go') return a
    const found = this.deps.browser.element(a.ref)
    if (!found) return err(t('job.noElement'))
    if (a.kind === 'page_type') {
      if (found.element.role !== 'field') return err(t('job.onlyField'))
      if (found.element.sensitive) {
        return {
          outcome: 'blocked',
          detail: t('job.secretField')
        }
      }
    }
    return { ...a, label: found.element.label, pageUrl: found.url }
  }

  /** Run a page action after the approval of the gate (a read needs none). */
  private async runPage(
    a: PageAction,
    signal: AbortSignal
  ): Promise<{ outcome: StepOutcome; detail?: string }> {
    const b = this.deps.browser
    try {
      let text: string
      switch (a.kind) {
        case 'page_read':
          text = describeSnapshot(await b.read(signal))
          break
        case 'page_click':
          text = await b.click(a.ref, signal)
          break
        case 'page_type':
          text = await b.type(a.ref, a.text, signal)
          break
        case 'page_go':
          text = await b.go(a.url, signal)
          break
      }
      // The page and the extension are outside sources: the text goes to the model as data.
      this.remember(text)
      return { outcome: 'ok', detail: a.kind === 'page_read' ? t('job.pageRead') : undefined }
    } catch (e) {
      if (signal.aborted) return { outcome: 'stopped' }
      this.remember(`Error: ${(e as Error).message}`)
      return { outcome: 'error', detail: t('job.browserFailed') }
    }
  }

  private async perform(a: ResolvedAction, signal: AbortSignal): Promise<void> {
    const { input } = this.deps
    const point = async (): Promise<void> => {
      if (!a.at) throw new Error('The action has no position.')
      this.deps.expectPointer(a.at)
      if (signal.aborted) throw new Error('stopped')
      await input.moveTo(a.at)
      if (signal.aborted) throw new Error('stopped')
    }
    switch (a.kind) {
      case 'move':
        return point()
      case 'click':
        await point()
        return input.click(a.button, a.count)
      case 'scroll':
        await point()
        return input.scroll(a.dir, a.amount)
      case 'type':
        return input.typeText(a.text, signal)
      case 'key':
        return input.pressKey(a.combo)
      case 'open_app':
        return this.deps.desktop.openApp(a.app)
      case 'web_search':
        return this.deps.desktop.search(a.query)
      case 'tool':
      case 'page_read':
      case 'page_click':
      case 'page_type':
      case 'page_go':
        throw new Error('This action does not go through the input backend.')
    }
  }

  private overBudget(): string | null {
    if (this.rec.tokens >= this.limits.maxTokens) {
      return t('job.limit.tokens', { max: this.limits.maxTokens })
    }
    if (this.rec.costUsd !== null && this.rec.costUsd >= this.limits.maxCostUsd) {
      return t('job.limit.cost', { max: this.limits.maxCostUsd })
    }
    return null
  }

  private stopText(): string {
    return t(STOP_KEY[this.stopReason ?? 'button'])
  }

  private addStep(
    n: number,
    thought: string,
    action: string,
    outcome: StepOutcome,
    note?: string
  ): void {
    this.rec.steps.push({ n, thought, action, outcome, ...(note ? { note } : {}) })
    this.changed()
  }

  private end(status: JobStatus, reason: string): JobRecord {
    if (this.rec.endedAt === undefined) {
      this.rec.status = status
      this.rec.reason = reason
      this.rec.endedAt = this.deps.now()
      this.changed()
    }
    return this.record
  }

  private changed(): void {
    this.deps.onChange(this.record)
  }
}
