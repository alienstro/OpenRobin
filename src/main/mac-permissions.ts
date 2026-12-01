/**
 * macOS privacy permissions (TCC): Screen Recording, Accessibility and Microphone.
 * Each function is safe to call on any system: off macOS it reports "granted" or does nothing.
 */
import { dialog, shell, systemPreferences } from 'electron'
import type { MacPane, MacPermissions } from '../shared/ipc'
import { log } from './log'

const isMac = process.platform === 'darwin'

/** The System Settings pages. The URL scheme works on macOS 13 and later (14+ is the target). */
const PANES: Record<MacPane, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  inputMonitoring: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent'
}

export const openPane = (pane: MacPane): Promise<void> => shell.openExternal(PANES[pane])

/** Screen Recording: 'granted', 'denied', 'restricted' or 'not-determined'. */
export const screenStatus = (): string =>
  isMac ? systemPreferences.getMediaAccessStatus('screen') : 'granted'

export const hasScreenAccess = (): boolean => screenStatus() === 'granted'

/** True when the app may listen to global keys. Pass `prompt` to show the system dialog. */
export const hasAccessibility = (prompt = false): boolean =>
  !isMac || systemPreferences.isTrustedAccessibilityClient(prompt)

export function permissions(): MacPermissions {
  return {
    screen: screenStatus(),
    accessibility: hasAccessibility(),
    microphone: isMac ? systemPreferences.getMediaAccessStatus('microphone') : 'granted'
  }
}

/** Ask for the microphone when macOS has not been asked yet. The tour does it on the first run. */
export async function ensureMicAccess(): Promise<void> {
  if (!isMac || systemPreferences.getMediaAccessStatus('microphone') !== 'not-determined') return
  await systemPreferences.askForMediaAccess('microphone')
}

let lastPromptAt = 0

/**
 * Tell the user that Screen Recording is off, with a button to open the right page.
 * It shows at most one dialog in 30 seconds, so a failed question does not stack dialogs.
 */
export async function promptScreenAccess(): Promise<void> {
  if (Date.now() - lastPromptAt < 30_000) return
  lastPromptAt = Date.now()
  const r = await dialog.showMessageBox({
    type: 'info',
    message: 'OpenRobin needs Screen Recording',
    detail:
      'OpenRobin cannot see your screen yet. Open System Settings › Privacy & Security › Screen Recording, turn on OpenRobin, then start OpenRobin again.',
    buttons: ['Open System Settings', 'Not now'],
    defaultId: 0,
    cancelId: 1
  })
  if (r.response === 0) await openPane('screen')
}

/** Poll until Accessibility is on, then call `cb` once. Returns a function that cancels. */
export function onAccessibilityGranted(cb: () => void, everyMs = 3000): () => void {
  if (!isMac) return () => undefined
  const timer = setInterval(() => {
    if (!hasAccessibility()) return
    clearInterval(timer)
    log('mac', 'accessibility granted')
    cb()
  }, everyMs)
  return () => clearInterval(timer)
}
