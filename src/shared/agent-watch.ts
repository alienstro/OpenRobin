/**
 * Detects that the user moved the mouse. The agent also moves the pointer, and the position
 * feed comes late, so the watch knows where the agent put the pointer. It accepts that
 * position, and the old one for a short time. Any other position is the user.
 * After `arm`, the watch first waits until the feed is quiet: a late report of an earlier move
 * (for example the click on a system dialog) must not count as a take back.
 * A system dialog (for example a KDE permission dialog) can leave the feed stale. The pointer
 * then jumps once when the feed wakes up. A lenient watch accepts that one jump before the
 * agent makes its first move.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { Point } from './pointing'

/** The pointer may differ from the aimed spot by this many pixels (rounding, scale). */
export const TOLERANCE_PX = 6
/** After an agent move, the feed may still show the old position for this long. */
export const SETTLE_MS = 600
/** After `arm`, the feed must show no new position for this long before the watch judges. */
export const QUIET_MS = 800

export class PointerWatch {
  private home: Point | null = null
  private previous: Point | null = null
  private movedAt = 0
  private paused = false
  /** False while the watch waits for a quiet feed. */
  private settled = true
  private lastChangeAt = 0
  /** True when the watch may adopt one jump of a stale feed before the first agent move. */
  private freeJump = false

  constructor(
    private readonly tolerance = TOLERANCE_PX,
    private readonly settleMs = SETTLE_MS,
    private readonly quietMs = QUIET_MS
  ) {}

  /**
   * Start to watch. `at` is the last known position, or null. The user may have moved the
   * pointer a moment ago (a click on a dialog or on a button), so the watch adopts every new
   * position until the feed has been quiet for QUIET_MS.
   */
  arm(at: Point | null, now: number, lenient = false): void {
    this.freeJump = lenient
    this.home = at
    this.previous = null
    this.paused = false
    this.settled = false
    this.lastChangeAt = now
  }

  /** Where the watch thinks the pointer rests. For the log. */
  get baseline(): Point | null {
    return this.home
  }

  /** The user works with the pointer (the approval prompt shows): do not report a move. */
  pause(): void {
    this.paused = true
  }

  /** The agent moves the pointer to this spot. Call it before the move. */
  expect(to: Point, now: number): void {
    this.freeJump = false
    this.previous = this.home
    this.home = to
    this.movedAt = now
    this.lastChangeAt = now
  }

  /** True when this sample is a move of the user. */
  sample(p: Point | null, now: number): boolean {
    if (!p || this.paused) return false
    if (!this.home) this.home = p
    if (!this.settled) {
      if (!near(p, this.home, this.tolerance)) {
        this.home = p
        this.lastChangeAt = now
      } else if (now - this.lastChangeAt >= this.quietMs) this.settled = true
      return false
    }
    if (near(p, this.home, this.tolerance)) return false
    if (this.freeJump) {
      this.freeJump = false
      this.home = p
      return false
    }
    const settling = now - this.movedAt < this.settleMs
    return !(settling && this.previous && near(p, this.previous, this.tolerance))
  }
}

const near = (a: Point, b: Point, tol: number): boolean =>
  Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol
