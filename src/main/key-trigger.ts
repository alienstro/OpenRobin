/**
 * Opens the question box when the user taps a modifier key twice (for example Ctrl).
 * It needs a global key listener. Electron has none, so it uses the optional `uiohook-napi`
 * module. That module sees all keys on X11 and macOS. A native Wayland session gives apps no
 * global key events, so the portal shortcut is the way to open the box there.
 * The 'custom' trigger binds the user's own keys with globalShortcut instead (ADR 0019).
 */
import { globalShortcut } from 'electron'
import { chordLabel, resolveAsk, toAccelerator } from '../shared/chord'
import { DoubleTapDetector, type Modifier } from '../shared/double-tap'
import { subscribeKeys } from './key-hook'
import { openTyped } from './loop'
import { hasAccessibility } from './mac-permissions'
import { log } from './log'
import { t } from '../shared/i18n'
import { getSettings } from './settings-store'
import type { Settings } from '../shared/settings'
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
    return t('trigger.wayland')
  }
  if (process.platform === 'darwin' && !hasAccessibility()) {
    return t('trigger.needsAccessibility')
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
    return t('trigger.active', { modifier })
  } catch (e) {
    log('key-trigger', 'unavailable:', (e as Error).message)
    return t('trigger.unavailable')
  }
}

let status = ''
let askAccel: string | null = null

/** Stop the double-tap listener and let the custom ask keys go. */
export function stopTypedTrigger(): void {
  stopKeyTrigger()
  if (askAccel) globalShortcut.unregister(askAccel)
  askAccel = null
}

/** The state of the key listener, for the settings window. */
export const typedStatus = (): string => status || t('trigger.off')

/**
 * Start or stop the ask-box keys to match the settings. Returns the new status, and `ok: false`
 * when the OS refused the custom keys.
 */
export async function applyTypedTrigger(
  s: Settings = getSettings()
): Promise<{ status: string; ok: boolean }> {
  stopTypedTrigger()
  const trigger = s.typedTrigger
  let ok = true
  if (trigger === 'off') {
    status = t('trigger.off')
  } else if (trigger === 'custom') {
    const keys = resolveAsk(s.askKeys)
    const label = chordLabel(keys, process.platform === 'darwin')
    if (process.env['XDG_SESSION_TYPE'] === 'wayland') {
      status = t('trigger.wayland')
    } else if (globalShortcut.register(toAccelerator(keys), openTyped)) {
      askAccel = toAccelerator(keys)
      status = t('trigger.custom', { keys: label })
    } else {
      ok = false
      status = t('keys.refused')
    }
  } else {
    status = await startKeyTrigger(trigger.replace('double-', '') as Modifier, openTyped)
  }
  return { status, ok }
}
