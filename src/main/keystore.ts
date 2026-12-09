import { app } from 'electron'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { log } from './log'
import { t } from '../shared/i18n'
import { loadOrCreateKey, open, seal } from './file-cipher'

/**
 * Where the OpenRouter key comes from. A stored key is encrypted with the app's own key file,
 * never with the OS keychain, so no system prompt appears (ADR 0008). The key never leaves the
 * main process: the UI only learns "set / not set".
 */
export type KeySource = 'stored' | 'env' | 'none'

export interface KeyStatus {
  source: KeySource
  /** Where secrets are kept: always 'file' (ADR 0008). */
  backend: string
  /** False only when the secret key file cannot be read or made. */
  canStore: boolean
}

/** Loaded once at startup, after app.getPath works. */
let cached: string | null = null
let hasStored = false
let secure = false

// A new name: a read of the old keychain-encrypted 'openrobin.key' would prompt (ADR 0008).
const keyFile = (): string => join(app.getPath('userData'), 'openrouter-key.bin')
const oldKeychainFile = (): string => join(app.getPath('userData'), 'openrobin.key')
/** The key that encrypts every stored secret (this file and secret-store.ts). */
export const secretKeyPath = (): string => join(app.getPath('userData'), 'secret.key')
const mcpSecretsFile = (): string => join(app.getPath('userData'), 'mcp-secrets.json')

export function storageBackend(): string {
  return 'file'
}

let secretKeyCache: Buffer | null = null

/** The secret key, read once, or null when the file cannot be read or made (ADR 0008). */
export function secretKey(): Buffer | null {
  if (secretKeyCache) return secretKeyCache
  if (!existsSync(secretKeyPath()) && (existsSync(keyFile()) || existsSync(mcpSecretsFile()))) {
    log('key', 'secret.key is missing: the stored secrets cannot be read and must be entered again')
  }
  try {
    secretKeyCache = loadOrCreateKey(secretKeyPath())
  } catch (e) {
    log('key', 'secret key file unusable:', (e as Error).message)
  }
  secure = secretKeyCache !== null
  return secretKeyCache
}

/** Dev only: OPENROUTER_API_KEY from the environment or a git-ignored .env next to package.json. */
function devEnvKey(): string | null {
  const fromEnv = process.env['OPENROUTER_API_KEY']?.trim()
  if (fromEnv) return fromEnv
  if (app.isPackaged) return null
  const file = join(app.getAppPath(), '.env')
  if (!existsSync(file)) return null
  const m = /^\s*OPENROUTER_API_KEY\s*=\s*["']?([^"'\r\n#]+?)["']?\s*$/m.exec(
    readFileSync(file, 'utf8')
  )
  return m?.[1]?.trim() || null
}

async function readStored(key: Buffer): Promise<string | null> {
  try {
    if (!existsSync(keyFile())) return null
    return open(key, await readFile(keyFile()))
  } catch (e) {
    log('key', 'could not decrypt stored key:', (e as Error).message)
    return null
  }
}

export async function initKeystore(): Promise<void> {
  const key = secretKey()
  const stored = key ? await readStored(key) : null
  hasStored = stored !== null
  cached = stored ?? devEnvKey()
  log('key', 'backend', storageBackend(), 'secure', secure, 'source', keyStatus().source)
}

/** The key to use right now (stored key wins over the dev env key). Main process only. */
export function getApiKey(): string | null {
  return cached
}

export function keyStatus(): KeyStatus {
  return {
    source: hasStored ? 'stored' : cached ? 'env' : 'none',
    backend: storageBackend(),
    canStore: secure
  }
}

export async function saveApiKey(key: string): Promise<void> {
  const k = key.trim()
  if (!k) throw new Error(t('key.empty'))
  const secret = secretKey()
  if (!secret) throw new Error(t('key.noKeychain', { backend: storageBackend() }))
  await mkdir(dirname(keyFile()), { recursive: true })
  await writeFile(keyFile(), seal(secret, k), { mode: 0o600 })
  await chmod(keyFile(), 0o600).catch(() => undefined)
  cached = k
  hasStored = true
  // Best effort: the old file can only be read with a keychain prompt (ADR 0008).
  await rm(oldKeychainFile(), { force: true }).catch(() => undefined)
}

export async function clearApiKey(): Promise<void> {
  await rm(keyFile(), { force: true })
  await rm(oldKeychainFile(), { force: true }).catch(() => undefined)
  hasStored = false
  cached = devEnvKey()
}
