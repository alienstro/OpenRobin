/**
 * Tracks a held key chord (for example Ctrl+Alt+Space) from raw key events.
 * The chord is "down" while one key of each group is held. It reports the change once.
 * This file has no Electron imports, so the unit tests can run it.
 */

/** Each group holds the alternative key codes of one key (left and right Ctrl, for example). */
export type ChordGroups = readonly (readonly number[])[]

export type ChordChange = 'down' | 'up' | null

export class ChordTracker {
  private readonly held = new Set<number>()
  private active = false

  constructor(private readonly groups: ChordGroups) {}

  /** Feed one key event. Returns 'down' when the chord completes and 'up' when it breaks. */
  handle(type: 'down' | 'up', keycode: number): ChordChange {
    if (type === 'down') this.held.add(keycode)
    else this.held.delete(keycode)
    const complete = this.groups.every((g) => g.some((k) => this.held.has(k)))
    if (complete === this.active) return null
    this.active = complete
    return complete ? 'down' : 'up'
  }

  /** Forget all keys, and report 'up' if the chord was down. Call it when the hook stops. */
  reset(): ChordChange {
    this.held.clear()
    const was = this.active
    this.active = false
    return was ? 'up' : null
  }
}

/** uiohook-napi key codes (the same on every platform). */
export const KEY = {
  ctrl: [29, 3613],
  alt: [56, 3640],
  space: [57]
} as const

/**
 * The macOS push-to-talk chord: hold Control+Option. Ctrl+Option+Space is a system shortcut
 * for the next input source, so the chord has no letter key.
 */
export const MAC_PTT_CHORD: ChordGroups = [KEY.ctrl, KEY.alt]

/**
 * A modifier-only chord also appears in normal shortcuts (Ctrl+Option+Arrow). The gate calls
 * `onDown` only when the chord is still held after `delayMs` and no other key came meanwhile.
 * `onUp` runs only after an `onDown`.
 */
export class HoldGate {
  private timer: ReturnType<typeof setTimeout> | undefined
  private fired = false

  constructor(
    private readonly delayMs: number,
    private readonly onDown: () => void,
    private readonly onUp: () => void
  ) {}

  /** Feed the result of `ChordTracker.handle`. */
  change(c: ChordChange): void {
    if (c === 'down') {
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.fired = true
        this.onDown()
      }, this.delayMs)
    } else if (c === 'up') {
      this.cancel()
      if (this.fired) {
        this.fired = false
        this.onUp()
      }
    }
  }

  /** Another key went down. It cancels a chord that did not fire yet. */
  otherKey(): void {
    this.cancel()
  }

  private cancel(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
