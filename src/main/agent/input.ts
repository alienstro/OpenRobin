/**
 * The one interface for input that the agent uses. A backend moves the pointer, clicks, scrolls
 * and types on the real desktop. Only the executor of a job calls it, and only after the
 * approval gate said yes. Free of Electron imports, so the unit tests can use a fake.
 */
import type { KeyCombo, MouseButton, ScrollDir } from '../../shared/agent-action'
import type { Point } from '../../shared/pointing'

export interface InputBackend {
  /** Short name for the log and the jobs window. */
  readonly name: string
  /** Get the permission of the system. Rejects with a message for the user when it is refused. */
  start(): Promise<void>
  /** Put the pointer on a global logical position. */
  moveTo(p: Point): Promise<void>
  click(button: MouseButton, count: 1 | 2): Promise<void>
  /** `amount` wheel steps. */
  scroll(dir: ScrollDir, amount: number): Promise<void>
  /** Type the text. Checks `signal` between the characters. */
  typeText(text: string, signal: AbortSignal): Promise<void>
  pressKey(combo: KeyCombo): Promise<void>
  /** Release every button and key that may be held. Must never throw. */
  releaseAll(): Promise<void>
  /** End the session and give the permission back. */
  close(): Promise<void>
}
