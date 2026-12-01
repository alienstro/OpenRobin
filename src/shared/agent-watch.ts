/**
 * Detects that the user moved the mouse. The agent also moves the pointer, and the position
 * feed comes late, so the watch knows where the agent put the pointer. It accepts that
 * position, and the old one for a short time. Any other position is the user.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { Point } from './pointing'

/** The pointer may differ from the aimed spot by this many pixels (rounding, scale). */
export const TOLERANCE_PX = 6
/** After an agent move, the feed may still show the old position for this long. */
export const SETTLE_MS = 600

export class PointerWatch {
  private home: Point | null = null
  private previous: Point | null = null
  private movedAt = 0
  private paused = false

  constructor(
    private readonly tolerance = TOLERANCE_PX,
    private readonly settleMs = SETTLE_MS
  ) {}

  /**
   * Start to watch from this position (the user may have moved it, for example to a button).
   * With null, the first position that the feed reports is the baseline.
   */
  arm(at: Point | null): void {
    this.home = at
    this.previous = null
    this.paused = false
  }

  /** The user works with the pointer (the approval prompt shows): do not report a move. */
  pause(): void {
    this.paused = true
  }

  /** The agent moves the pointer to this spot. Call it before the move. */
  expect(to: Point, now: number): void {
    this.previous = this.home
    this.home = to
    this.movedAt = now
  }

  /** True when this sample is a move of the user. */
  sample(p: Point | null, now: number): boolean {
    if (!p || this.paused) return false
    // The feed had no position when the watch started. The first position is the baseline.
    this.home ??= p
    if (near(p, this.home, this.tolerance)) return false
    const settling = now - this.movedAt < this.settleMs
    return !(settling && this.previous && near(p, this.previous, this.tolerance))
  }
}

const near = (a: Point, b: Point, tol: number): boolean =>
  Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol
