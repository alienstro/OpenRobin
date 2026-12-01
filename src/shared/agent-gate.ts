/**
 * The approval gate. An action runs only when `check` resolves to true. Every failure of the
 * prompt (an error, a timeout, a stop) resolves to false: the gate fails closed.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { ActionKind, ResolvedAction } from './agent-action'

export type Decision = 'once' | 'job' | 'deny'

/**
 * Only these kinds can get a grant for the whole job. A `key` or `type` grant would cover other
 * keys or other text than the user saw, such as Enter after a typed command (review B1).
 */
const JOB_GRANTABLE: ReadonlySet<ActionKind> = new Set<ActionKind>(['move', 'click', 'scroll'])

/** True when the prompt may offer "Allow for this job" for the action. */
export const canGrantForJob = (a: { kind: ActionKind }): boolean => JOB_GRANTABLE.has(a.kind)

export class ApprovalGate {
  /** The action kinds that the user allowed for the whole job. */
  private readonly grants = new Set<ActionKind>()

  /**
   * `ask` shows the prompt and resolves to the choice of the user. The default is to ask for
   * each action: only the user can start a grant, with "Allow for this job".
   */
  constructor(
    private readonly ask: (a: ResolvedAction, signal: AbortSignal) => Promise<Decision>
  ) {}

  /** True when the user allowed the action. */
  async check(action: ResolvedAction, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return false
    if (this.covers(action)) return true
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
    if (decision === 'job' && canGrantForJob(action)) this.grants.add(action.kind)
    return decision === 'once' || decision === 'job'
  }

  /** True when a grant of the user answers the action with no prompt. */
  covers(action: ResolvedAction): boolean {
    return canGrantForJob(action) && this.grants.has(action.kind)
  }

  /** For the log and the tests. */
  granted(kind: ActionKind): boolean {
    return this.grants.has(kind)
  }
}
