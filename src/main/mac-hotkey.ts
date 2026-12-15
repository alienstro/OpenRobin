/**
 * macOS push-to-talk with a real key down and key up: hold the stored chord (default
 * Control+Option, ADR 0019). It uses the shared key hook (uiohook-napi), which needs the
 * Accessibility permission. Without it, index.ts falls back to Electron's globalShortcut
 * (down only) and starts the hook later, when the user allows Accessibility.
 */
import { ChordTracker, HoldGate, toGroups } from '../shared/chord'
import { subscribeKeys } from './key-hook'
import type { PttHandlers } from './hotkey'
import { hasAccessibility } from './mac-permissions'
import { log } from './log'

/** The chord must stay down this long before it counts. */
const ARM_MS = 150

let stop: (() => void) | null = null
/** Each stop or start makes the start that still waits for the hook out of date. */
let generation = 0

/** Stop the listener. A chord that is held gets its key up. */
export function stopMacHotkey(): void {
  generation++
  stop?.()
  stop = null
}

/**
 * Start the chord listener for `keys` (key names). Returns false when Accessibility is off or
 * the hook cannot start. It never opens a system dialog: the tour and the tray do that.
 */
export async function startMacHotkey(h: PttHandlers, keys: readonly string[]): Promise<boolean> {
  stopMacHotkey()
  const mine = generation
  if (!hasAccessibility()) return false
  const groups = toGroups(keys)
  const chordKeys = new Set(groups.flat())
  const chord = new ChordTracker(groups)
  const gate = new HoldGate(
    ARM_MS,
    () => h.onDown('keyhook'),
    () => h.onUp('keyhook')
  )
  try {
    const unsubscribe = await subscribeKeys({
      onKey: (type, keycode) => {
        if (type === 'down' && !chordKeys.has(keycode)) gate.otherKey()
        gate.change(chord.handle(type, keycode))
      }
    })
    // A pause or a newer bind came during the wait: do not leave a second listener.
    if (mine !== generation) {
      unsubscribe()
      return true
    }
    stop = () => {
      unsubscribe()
      gate.change(chord.reset())
    }
    log('hotkey', 'macOS key hook active', keys.join('+'))
    return true
  } catch (e) {
    log('hotkey', 'macOS key hook failed:', (e as Error).message)
    return false
  }
}
