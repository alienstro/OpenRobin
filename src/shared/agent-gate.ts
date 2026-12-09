/**
 * The approval gate. An action runs only when `check` resolves to true. Every failure of the
 * prompt (an error, a timeout, a stop) resolves to false: the gate fails closed.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { ActionKind, ResolvedAction } from './agent-action'

export type Decision = 'once' | 'job' | 'deny'

/** Only these kinds can get a grant for the whole job. Tools and page actions always ask (ADR 0017). */
const JOB_GRANTABLE: ReadonlySet<ActionKind> = new Set<ActionKind>([
  'move',
  'click',
  'scroll',
  'type',
  'key'
])

/** True when the prompt may offer "Allow for this job" for the action. */
export const canGrantForJob = (a: { kind: ActionKind }): boolean => JOB_GRANTABLE.has(a.kind)

/** What a job grant covers. A key grant covers the same combo only, so Enter still asks (ADR 0017). */
function grantOf(a: ResolvedAction): string {
  if (a.kind !== 'key') return a.kind
  return `key:${[...a.combo.modifiers].sort().join('+')}+${a.combo.key}`
}

export class ApprovalGate {
  /** What the user allowed for the whole job: action kinds, and key combos. */
  private readonly grants = new Set<string>()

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
    if (decision === 'job' && canGrantForJob(action)) this.grants.add(grantOf(action))
    return decision === 'once' || decision === 'job'
  }

  /** True when a grant or "Always allow" answers the action with no prompt. */
  covers(action: ResolvedAction): boolean {
    if (this.always()) return true
    return canGrantForJob(action) && this.grants.has(grantOf(action))
  }

  /** For the log and the tests. */
  granted(kind: ActionKind): boolean {
    return this.grants.has(kind)
  }
}
