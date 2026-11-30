/**
 * Opens the question box when the user taps a modifier key twice (for example Ctrl).
 * It needs a global key listener. Electron has none, so it uses the optional `uiohook-napi`
 * module. That module sees all keys on X11 and macOS. A native Wayland session gives apps no
 * global key events, so the portal shortcut is the way to open the box there.
 */
import { DoubleTapDetector, type KeyEvent, type Modifier } from '../shared/double-tap'
import { openTyped } from './loop'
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

interface Hook {
  on(event: 'keydown' | 'keyup', cb: (e: { keycode: number }) => void): void
  on(event: 'click', cb: () => void): void
  removeAllListeners(): void
  start(): void
  stop(): void
}

let hook: Hook | null = null

export function stopKeyTrigger(): void {
  if (!hook) return
  try {
    hook.removeAllListeners()
    hook.stop()
  } catch (e) {
    log('key-trigger', 'stop failed:', (e as Error).message)
  }
  hook = null
}

/** Start the listener. Returns a short status line for the settings window. */
export async function startKeyTrigger(modifier: Modifier, onFire: () => void): Promise<string> {
  stopKeyTrigger()
  if (process.env['XDG_SESSION_TYPE'] === 'wayland') {
    return 'Not available on native Wayland. Use the "type a question" shortcut instead.'
  }
  try {
    const mod = (await import('uiohook-napi')) as unknown as { uIOhook: Hook }
    const detector = new DoubleTapDetector(modifier)
    const feed =
      (type: KeyEvent['type']) =>
      (e: { keycode: number }): void => {
        if (detector.handle({ type, key: CODES[e.keycode] ?? 'other', t: Date.now() })) onFire()
      }
    mod.uIOhook.on('keydown', feed('down'))
    mod.uIOhook.on('keyup', feed('up'))
    // A real click: a walkthrough step advances if the pointer is on its target (X11, macOS).
    mod.uIOhook.on('click', () => noteClick())
    mod.uIOhook.start()
    hook = mod.uIOhook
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
