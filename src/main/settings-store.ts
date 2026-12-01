import { app } from 'electron'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../shared/settings'
import { log } from './log'
import { getLocale, resolveLocale, setLocale } from '../shared/i18n'

let current: Settings = { ...DEFAULT_SETTINGS }
const languageListeners = new Set<() => void>()

/** Call `fn` after the language of the app changed (the windows and the tray draw again). */
export const onLanguageChange = (fn: () => void): void => void languageListeners.add(fn)

/** Set the locale of this process from the language setting. Returns true when it changed. */
function applyLanguage(): boolean {
  const next = resolveLocale(current.language, app.getLocale())
  const changed = next !== getLocale().code
  setLocale(next)
  return changed
}
const file = (): string => join(app.getPath('userData'), 'settings.json')

export async function loadSettings(): Promise<Settings> {
  try {
    current = normalizeSettings(JSON.parse(await readFile(file(), 'utf8')))
  } catch {
    current = { ...DEFAULT_SETTINGS }
  }
  applyLanguage()
  return current
}

export const getSettings = (): Settings => current

export async function saveSettings(next: unknown): Promise<Settings> {
  const merged = normalizeSettings(next)
  // Write first: when the write fails, the windows keep the old language and the old settings.
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(file(), JSON.stringify(merged, null, 2))
  current = merged
  if (applyLanguage()) for (const fn of languageListeners) fn()
  log('settings', 'saved', current)
  return current
}
