/**
 * Tracks a held key chord (for example Ctrl+Alt+Space) from raw key events.
 * The chord is "down" while one key of each group is held. It reports the change once.
 * This file has no Electron imports, so the unit tests can run it.
 */
import type { MessageKey } from './locales/en'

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
 * A stored chord is a list of key names in Electron accelerator spelling (ADR 0019).
 * The key hook, `globalShortcut` and the labels all come from this one table.
 * The modifiers are in their fixed order.
 */
const MODIFIERS: Record<string, readonly number[]> = {
  Control: KEY.ctrl,
  Alt: KEY.alt,
  Shift: [42, 54],
  Super: [3675, 3676]
}
const LETTER_CODES = [
  30, 48, 46, 32, 18, 33, 34, 35, 23, 36, 37, 38, 50, 49, 24, 25, 16, 19, 31, 20, 22, 47, 17, 45,
  21, 44
]
const DIGIT_CODES = [11, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const F_CODES = [59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 87, 88]
const CODES: Record<string, readonly number[]> = {
  ...MODIFIERS,
  Space: KEY.space,
  Escape: [1],
  ...Object.fromEntries(LETTER_CODES.map((c, i) => [String.fromCharCode(65 + i), [c]])),
  ...Object.fromEntries(DIGIT_CODES.map((c, i) => [String(i), [c]])),
  ...Object.fromEntries(F_CODES.map((c, i) => [`F${i + 1}`, [c]]))
}
const ORDER = Object.keys(MODIFIERS)
const isModifier = (k: string): boolean => k in MODIFIERS

/** The macOS key-hook default: hold Control+Option. Ctrl+Option+Space selects the next input source. */
export const DEFAULT_PTT_HOOK: readonly string[] = ['Control', 'Alt']
/** The `globalShortcut` default (macOS without Accessibility, X11). It needs a non-modifier key. */
export const DEFAULT_PTT_SHORTCUT: readonly string[] = ['Control', 'Alt', 'Space']
/** The ask-box default for "Custom keys". The Wayland portal suggests the same keys. */
export const DEFAULT_ASK: readonly string[] = ['Control', 'Alt', 'A']

/** Untrusted stored value to a sorted chord with no repeated key, or null. */
export function normalizeChord(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || !raw.length) return null
  if (!raw.every((k) => typeof k === 'string' && k in CODES)) return null
  const keys = [...new Set(raw as string[])]
  const rank = (k: string): number => (isModifier(k) ? ORDER.indexOf(k) : ORDER.length)
  return keys.sort((a, b) => rank(a) - rank(b))
}

export type ChordProblem = 'unsupported' | 'tooMany' | 'escape' | 'noModifier' | 'needsKey' | 'same'

/** The message of each problem, for the recorder and the main-process check. */
export const CHORD_MESSAGES: Record<ChordProblem, MessageKey> = {
  unsupported: 'keys.unsupported',
  tooMany: 'keys.tooMany',
  escape: 'keys.escape',
  noModifier: 'keys.noModifier',
  needsKey: 'keys.needsKey',
  same: 'keys.same'
}

/**
 * Why the chord cannot be used, or null. `modifierOnly` is true only for the macOS key hook:
 * `globalShortcut` needs a non-modifier key. `other` is the effective chord of the other shortcut.
 */
export function chordProblem(
  keys: readonly string[],
  opts: { modifierOnly: boolean; other?: readonly string[] }
): ChordProblem | null {
  if (!keys.length || !keys.every((k) => k in CODES)) return 'unsupported'
  if (keys.length > 3) return 'tooMany'
  if (keys.includes('Escape')) return 'escape'
  if (!keys.some(isModifier)) return 'noModifier'
  if (!opts.modifierOnly && keys.every(isModifier)) return 'needsKey'
  if (opts.other && toAccelerator(normalizeChord(keys) ?? keys) === toAccelerator(opts.other))
    return 'same'
  return null
}

export const toGroups = (keys: readonly string[]): ChordGroups => keys.map((k) => CODES[k] ?? [])

export const toAccelerator = (keys: readonly string[]): string => keys.join('+')

/** The key names as the platform shows them ("Ctrl+Option" on a Mac, "Ctrl+Alt" elsewhere). */
export function chordLabel(keys: readonly string[], mac: boolean): string {
  const names: Record<string, string> = mac
    ? { Control: 'Ctrl', Alt: 'Option', Super: 'Cmd' }
    : { Control: 'Ctrl' }
  return keys.map((k) => names[k] ?? k).join('+')
}

/** The push-to-talk keys in use. An empty list means the default of the path. */
export function resolvePtt(stored: readonly string[], hook: boolean): readonly string[] {
  if (!stored.length) return hook ? DEFAULT_PTT_HOOK : DEFAULT_PTT_SHORTCUT
  return !hook && stored.every(isModifier) ? DEFAULT_PTT_SHORTCUT : stored
}

/** The ask-box keys in use for "Custom keys". */
export const resolveAsk = (stored: readonly string[]): readonly string[] =>
  stored.length ? stored : DEFAULT_ASK

/** A DOM `KeyboardEvent.code` to a key name, or '?' for a key that a chord cannot use. */
export function keyFromCode(code: string): string {
  const m = /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/.exec(code)
  if (m) return m[1] === 'Meta' || m[1] === 'OS' ? 'Super' : (m[1] as string)
  const name = code.replace(/^Key|^Digit/, '')
  return name in CODES && !(name in MODIFIERS) ? name : '?'
}

/**
 * The Settings key recorder: the user holds the keys and lets go. The first key up ends it,
 * because macOS sends no key up for a letter while Cmd is held.
 */
export class ChordRecorder {
  private readonly held = new Set<string>()

  /** Returns the keys when the chord ends, 'cancel' for Escape alone, else null. */
  handle(type: 'down' | 'up', code: string): string[] | 'cancel' | null {
    const key = keyFromCode(code)
    if (type === 'down') {
      if (key === 'Escape' && !this.held.size) return 'cancel'
      this.held.add(key)
      return null
    }
    if (!this.held.size) return null
    const keys = normalizeChord([...this.held].filter((k) => k !== '?')) ?? []
    // An unknown key stays in the result, so the check shows 'unsupported'.
    const out = this.held.has('?') ? [...keys, '?'] : keys
    this.held.clear()
    return out
  }
}

/** The macOS push-to-talk default as key-hook groups. */
export const MAC_PTT_CHORD: ChordGroups = toGroups(DEFAULT_PTT_HOOK)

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
