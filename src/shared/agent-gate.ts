/**
 * The approval gate. An action runs only when `check` resolves to true. Every failure of the
 * prompt (an error, a timeout, a stop) resolves to false: the gate fails closed.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { ActionKind, ResolvedAction } from './agent-action'

export type Decision = 'once' | 'job' | 'deny'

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
    if (this.grants.has(action.kind)) return true
    let decision: Decision
    const stopped = new Promise<Decision>((resolve) =>
      signal.addEventListener('abort', () => resolve('deny'), { once: true })
    )
    try {
      // A prompt that never answers must not hold a stopped job.
      decision = await Promise.race([this.ask(action, signal), stopped])
    } catch {
      return false
    }
    // A stop that came while the prompt showed wins over a click on "Allow".
    if (signal.aborted) return false
    if (decision === 'job') this.grants.add(action.kind)
    return decision === 'once' || decision === 'job'
  }

  /** For the log and the tests. */
  granted(kind: ActionKind): boolean {
    return this.grants.has(kind)
  }
}
