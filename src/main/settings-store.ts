import { app } from 'electron'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../shared/settings'
import { log } from './log'

let current: Settings = { ...DEFAULT_SETTINGS }
const file = (): string => join(app.getPath('userData'), 'settings.json')

export async function loadSettings(): Promise<Settings> {
  try {
    current = normalizeSettings(JSON.parse(await readFile(file(), 'utf8')))
  } catch {
    current = { ...DEFAULT_SETTINGS }
  }
  return current
}

export const getSettings = (): Settings => current

export async function saveSettings(next: unknown): Promise<Settings> {
  current = normalizeSettings(next)
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(file(), JSON.stringify(current, null, 2))
  log('settings', 'saved', current)
  return current
}
