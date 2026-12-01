/**
 * macOS push-to-talk with a real key down and key up: hold Control+Option. It uses the shared
 * key hook (uiohook-napi), which needs the Accessibility permission. Without it, index.ts falls
 * back to Electron's globalShortcut (down only) and this module starts the hook later, when
 * the user allows Accessibility.
 */
import { ChordTracker, HoldGate, MAC_PTT_CHORD } from '../shared/chord'
import { subscribeKeys } from './key-hook'
import type { PttHandlers } from './hotkey'
import { hasAccessibility } from './mac-permissions'
import { log } from './log'

/** The chord must stay down this long before it counts. */
const ARM_MS = 150
const CHORD_KEYS = new Set(MAC_PTT_CHORD.flat())

let unsubscribe: (() => void) | null = null

export function stopMacHotkey(): void {
  unsubscribe?.()
  unsubscribe = null
}

/**
 * Start the chord listener. Returns false when Accessibility is off or the hook cannot start.
 * It never opens a system dialog: the tour and the tray do that.
 */
export async function startMacHotkey(h: PttHandlers): Promise<boolean> {
  stopMacHotkey()
  if (!hasAccessibility()) return false
  const chord = new ChordTracker(MAC_PTT_CHORD)
  const gate = new HoldGate(
    ARM_MS,
    () => h.onDown('keyhook'),
    () => h.onUp('keyhook')
  )
  try {
    unsubscribe = await subscribeKeys({
      onKey: (type, keycode) => {
        if (type === 'down' && !CHORD_KEYS.has(keycode)) gate.otherKey()
        gate.change(chord.handle(type, keycode))
      }
    })
    log('hotkey', 'macOS key hook active')
    return true
  } catch (e) {
    log('hotkey', 'macOS key hook failed:', (e as Error).message)
    return false
  }
}
