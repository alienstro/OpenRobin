/**
 * Named secrets for the MCP servers (tokens, OAuth data, env values). They use the same
 * Electron safeStorage rule as the OpenRouter key (keystore.ts): no real OS keychain, no storage.
 * The settings file never holds a secret, because the app logs the settings.
 */
import { app, safeStorage } from 'electron'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { keyStatus } from './keystore'

const file = (): string => join(app.getPath('userData'), 'mcp-secrets.json')

/** Reads and writes go one at a time, so two saves cannot overwrite each other. */
let queue: Promise<unknown> = Promise.resolve()
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = queue.then(fn, fn)
  queue = next.catch(() => undefined)
  return next
}

async function readAll(): Promise<Record<string, string>> {
  try {
    const raw: unknown = JSON.parse(await readFile(file(), 'utf8'))
    return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {}
  } catch {
    return {}
  }
}

async function writeAll(all: Record<string, string>): Promise<void> {
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(file(), JSON.stringify(all), { mode: 0o600 })
  await chmod(file(), 0o600).catch(() => undefined)
}

export const canStoreSecrets = (): boolean => keyStatus().canStore

export function getSecret(name: string): Promise<string | null> {
  return serial(async () => {
    const enc = (await readAll())[name]
    if (!enc || !canStoreSecrets()) return null
    try {
      return (await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'))).result
    } catch {
      return null
    }
  })
}

export function setSecret(name: string, value: string): Promise<void> {
  return serial(async () => {
    if (!canStoreSecrets()) {
      throw new Error('No system keychain is available, so OpenRobin cannot store the secret.')
    }
    const all = await readAll()
    all[name] = (await safeStorage.encryptStringAsync(value)).toString('base64')
    await writeAll(all)
  })
}

/** Delete every secret whose name starts with the prefix. */
export function deleteSecrets(prefix: string): Promise<void> {
  return serial(async () => {
    const all = await readAll()
    for (const k of Object.keys(all)) if (k.startsWith(prefix)) delete all[k]
    await writeAll(all)
  })
}
