/**
 * Detects a double tap of a modifier key (for example Ctrl) from raw key events.
 * A tap is a press and a release of the key alone, with no other key in between.
 * The detector fires on the release of the second tap, so Ctrl+C never counts.
 * This file has no Electron imports, so the unit tests can run it.
 */

export type Modifier = 'ctrl' | 'alt' | 'shift'

export interface KeyEvent {
  type: 'down' | 'up'
  /** The modifier that changed, or 'other' for any other key. */
  key: Modifier | 'other'
  /** Time in ms. */
  t: number
}

export interface DoubleTapOptions {
  /** A press longer than this is a hold, not a tap. */
  maxHoldMs?: number
  /** Maximum time from the first release to the second release. */
  maxGapMs?: number
}

export class DoubleTapDetector {
  private readonly maxHold: number
  private readonly maxGap: number
  private downAt: number | null = null
  private dirty = false
  private lastTapAt: number | null = null

  constructor(
    private readonly modifier: Modifier,
    opts: DoubleTapOptions = {}
  ) {
    this.maxHold = opts.maxHoldMs ?? 250
    this.maxGap = opts.maxGapMs ?? 450
  }

  /** Feed one key event. Returns true when a double tap just finished. */
  handle(e: KeyEvent): boolean {
    if (e.key !== this.modifier) {
      // Any other key, or another modifier, cancels the tap that is in progress.
      if (e.type === 'down') {
        this.dirty = true
        this.lastTapAt = null
      }
      return false
    }
    if (e.type === 'down') {
      if (this.downAt === null) {
        this.downAt = e.t
        this.dirty = false
      }
      return false
    }
    const downAt = this.downAt
    this.downAt = null
    if (downAt === null || this.dirty || e.t - downAt > this.maxHold) {
      this.lastTapAt = null
      return false
    }
    if (this.lastTapAt !== null && e.t - this.lastTapAt <= this.maxGap) {
      this.lastTapAt = null
      return true
    }
    this.lastTapAt = e.t
    return false
  }
}
