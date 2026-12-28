/**
 * The approval gate. An action runs only when `check` resolves to true. Every failure of the
 * prompt (an error, a timeout, a stop) resolves to false: the gate fails closed.
 * This file has no Electron imports, so the unit tests can run it.
 */
import { isRisky, type ResolvedAction } from './agent-action'
import { directCategory, type SmartCategories } from './agent-direct'

export type Decision = 'once' | 'job' | 'deny'

/** Settings › Permissions (ADR 0017, ADR 0021). Ask is the default. */
export const PERMISSION_MODES = ['ask', 'smart', 'always'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]
export interface Permissions {
  mode: PermissionMode
  smart: SmartCategories
}
const ASK: Permissions = {
  mode: 'ask',
  smart: { navigation: false, apps: false, media: false, search: false }
}

export class ApprovalGate {
  /** "Allow for this job": every later action of the job runs with no prompt (ADR 0017). */
  private allowedForJob = false

  /**
   * `ask` shows the prompt and resolves to the choice of the user. The default is to ask for
   * each action: only the user can start a grant, with "Allow for this job". `permissions` reads
   * the settings at each action, so a change applies at once.
   */
  constructor(
    private readonly ask: (a: ResolvedAction, signal: AbortSignal) => Promise<Decision>,
    private readonly permissions: () => Permissions = () => ASK
  ) {}

  /**
   * True when the user allowed the action. `direct` is true only for a direct command of the
   * user (agent-direct.ts), never for an action of the model.
   */
  async check(action: ResolvedAction, signal: AbortSignal, direct = false): Promise<boolean> {
    if (signal.aborted) return false
    if (this.covers(action, direct)) return true
    let decision: Decision
    let onAbort = (): void => undefined
    const stopped = new Promise<Decision>((resolve) => {
      onAbort = (): void => resolve('deny')
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      // A prompt that never answers must not hold a stopped job.
      decision = await Promise.race([this.ask(action, signal), stopped])
    } catch {
      return false
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
    // A stop that came while the prompt showed wins over a click on "Allow".
    if (signal.aborted) return false
    if (decision === 'job') this.allowedForJob = true
    return decision === 'once' || decision === 'job'
  }

  /** True when a grant or the mode answers the action with no prompt. */
  covers(action: ResolvedAction, direct = false): boolean {
    const { mode, smart } = this.permissions()
    if (mode === 'always') return true
    // An unknown mode asks, as Ask does.
    if (mode !== 'smart') return this.allowedForJob
    // Smart checks the source and the actual action: only a fixed action of an enabled group.
    const category = direct ? directCategory(action) : null
    if (category && smart[category] === true) return true
    return this.allowedForJob && !isRisky(action)
  }
}
