/**
 * macOS privacy permissions (TCC): Screen Recording, Accessibility and Microphone.
 * Each function is safe to call on any system: off macOS it reports "granted" or does nothing.
 */
import { dialog, shell, systemPreferences } from 'electron'
import type { MacPane, MacPermissions } from '../shared/ipc'
import { log } from './log'
import { t } from '../shared/i18n'

const isMac = process.platform === 'darwin'

/** The System Settings pages. The URL scheme works on macOS 13 and later (14+ is the target). */
const PANES: Record<MacPane, string> = {
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  inputMonitoring: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent'
}

/** A pane name from a page. An unknown name throws, so a page cannot open another address. */
export function knownPane(value: unknown): MacPane {
  const known = (Object.keys(PANES) as MacPane[]).find((p) => p === value)
  if (!known) throw new Error('bad pane')
  return known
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

/** macOS asks for the microphone only once, and does not tell if it showed the Accessibility prompt.
 * So each case but a first microphone request also opens System Settings. */
export async function requestMacPermission(pane: MacPane): Promise<void> {
  if (!isMac) return
  const now = permissions()
  if (pane === 'microphone' && now.microphone === 'not-determined') return ensureMicAccess()
  if (pane === 'accessibility' && !now.accessibility) hasAccessibility(true)
  await openPane(pane)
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
    message: t('mac.screenTitle'),
    detail: t('mac.screenDetail'),
    buttons: [t('mac.openSettings'), t('mac.notNow')],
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
