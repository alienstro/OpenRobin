/**
 * The approval gate. An action runs only when `check` resolves to true. Every failure of the
 * prompt (an error, a timeout, a stop) resolves to false: the gate fails closed.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { ResolvedAction } from './agent-action'

export type Decision = 'once' | 'job' | 'deny'

export class ApprovalGate {
  /** "Allow for this job": every later action of the job runs with no prompt (ADR 0017). */
  private allowedForJob = false

  /**
   * `ask` shows the prompt and resolves to the choice of the user. The default is to ask for
   * each action: only the user can start a grant, with "Allow for this job". `always` is the
   * "Always allow" setting, read at each action, so a change applies at once.
   */
  constructor(
    private readonly ask: (a: ResolvedAction, signal: AbortSignal) => Promise<Decision>,
    private readonly always: () => boolean = () => false
  ) {}

  /** True when the user allowed the action. */
  async check(action: ResolvedAction, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return false
    if (this.covers()) return true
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

  /** True when a grant or "Always allow" answers the action with no prompt. */
  covers(): boolean {
    return this.allowedForJob || this.always()
  }
}
