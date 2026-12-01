/**
 * Opens the question box when the user taps a modifier key twice (for example Ctrl).
 * It needs a global key listener. Electron has none, so it uses the optional `uiohook-napi`
 * module. That module sees all keys on X11 and macOS. A native Wayland session gives apps no
 * global key events, so the portal shortcut is the way to open the box there.
 */
import { DoubleTapDetector, type Modifier } from '../shared/double-tap'
import { subscribeKeys } from './key-hook'
import { openTyped } from './loop'
import { hasAccessibility } from './mac-permissions'
import { log } from './log'
import { getSettings } from './settings-store'
import { noteClick } from './tracker'

// Key codes of uiohook-napi (the same on every platform).
const CODES: Record<number, Modifier> = {
  29: 'ctrl',
  3613: 'ctrl',
  56: 'alt',
  3640: 'alt',
  42: 'shift',
  54: 'shift'
}

let unsubscribe: (() => void) | null = null

export function stopKeyTrigger(): void {
  unsubscribe?.()
  unsubscribe = null
}

/** Start the listener. Returns a short status line for the settings window. */
export async function startKeyTrigger(modifier: Modifier, onFire: () => void): Promise<string> {
  stopKeyTrigger()
  if (process.env['XDG_SESSION_TYPE'] === 'wayland') {
    return 'Not available on native Wayland. Use the "type a question" shortcut instead.'
  }
  if (process.platform === 'darwin' && !hasAccessibility()) {
    return 'Needs the Accessibility permission. Allow OpenRobin in System Settings › Privacy & Security › Accessibility.'
  }
  try {
    const detector = new DoubleTapDetector(modifier)
    unsubscribe = await subscribeKeys({
      onKey: (type, keycode) => {
        if (detector.handle({ type, key: CODES[keycode] ?? 'other', t: Date.now() })) onFire()
      },
      // A real click: a walkthrough step advances if the pointer is on its target (X11, macOS).
      onClick: () => noteClick()
    })
    return `Active (double-tap ${modifier})`
  } catch (e) {
    log('key-trigger', 'unavailable:', (e as Error).message)
    return 'Not available: the key listener could not start.'
  }
}

let status = 'Off'

/** The state of the key listener, for the settings window. */
export const typedStatus = (): string => status

/** Start or stop the double-tap listener to match the settings. Returns the new status. */
export async function applyTypedTrigger(): Promise<string> {
  const t = getSettings().typedTrigger
  if (t === 'off') {
    stopKeyTrigger()
    status = 'Off'
  } else {
    status = await startKeyTrigger(t.replace('double-', '') as Modifier, openTyped)
  }
  return status
}
