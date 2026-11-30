import { app, safeStorage } from 'electron'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { log } from './log'

/**
 * Where the OpenRouter key comes from. Stored keys are encrypted with Electron safeStorage,
 * which uses the OS keychain (KWallet / GNOME libsecret on Linux, Keychain on macOS) to hold
 * the encryption key. The key never leaves the main process: the UI only learns "set / not set".
 */
export type KeySource = 'keychain' | 'env' | 'none'

export interface KeyStatus {
  source: KeySource
  /** Backend name: kwallet6, gnome_libsecret, keychain, basic_text (unsafe), ... */
  backend: string
  /** False when the OS offers no real keychain, in which case we refuse to store the key. */
  canStore: boolean
}

/** Loaded once at startup (the safeStorage async API needs the app to be ready). */
let cached: string | null = null
let hasStored = false
let secure = false

const keyFile = (): string => join(app.getPath('userData'), 'openrobin.key')

export function storageBackend(): string {
  if (process.platform === 'linux') {
    try {
      return safeStorage.getSelectedStorageBackend()
    } catch {
      return 'unknown'
    }
  }
  return process.platform === 'darwin' ? 'keychain' : 'dpapi'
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

async function readStored(): Promise<string | null> {
  try {
    if (!existsSync(keyFile())) return null
    const { result } = await safeStorage.decryptStringAsync(await readFile(keyFile()))
    return result
  } catch (e) {
    log('key', 'could not decrypt stored key:', (e as Error).message)
    return null
  }
}

/** The keychain can hang (no wallet service, no prompt). The app must still start. */
const KEYCHAIN_WAIT_MS = 4000

export async function initKeystore(): Promise<void> {
  const b = storageBackend()
  const available = await Promise.race([
    safeStorage.isAsyncEncryptionAvailable(),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), KEYCHAIN_WAIT_MS))
  ])
  secure = available && b !== 'basic_text' && b !== 'unknown'
  const stored = secure ? await readStored() : null
  hasStored = stored !== null
  cached = stored ?? devEnvKey()
  log('key', 'backend', b, 'secure', secure, 'source', keyStatus().source)
}

/** The key to use right now (stored key wins over the dev env key). Main process only. */
export function getApiKey(): string | null {
  return cached
}

export function keyStatus(): KeyStatus {
  return {
    source: hasStored ? 'keychain' : cached ? 'env' : 'none',
    backend: storageBackend(),
    canStore: secure
  }
}

export async function saveApiKey(key: string): Promise<void> {
  const k = key.trim()
  if (!k) throw new Error('The key is empty.')
  if (!secure) {
    throw new Error(
      `No system keychain available (backend: ${storageBackend()}). ` +
        'Start KWallet / GNOME Keyring, or set OPENROUTER_API_KEY in the environment instead.'
    )
  }
  await mkdir(dirname(keyFile()), { recursive: true })
  await writeFile(keyFile(), await safeStorage.encryptStringAsync(k), { mode: 0o600 })
  await chmod(keyFile(), 0o600).catch(() => undefined)
  cached = k
  hasStored = true
}

export async function clearApiKey(): Promise<void> {
  await rm(keyFile(), { force: true })
  hasStored = false
  cached = devEnvKey()
}
