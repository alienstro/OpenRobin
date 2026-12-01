/**
 * Pairing of a browser extension with the app. The user reads a 6-digit code in Settings and types
 * it in the popup of the extension. The app then gives the extension a long random token. It keeps
 * only the SHA-256 of the token. No Electron import, so the unit tests can run it.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'

export const CODE_TTL_MS = 120_000
export const MAX_CODE_TRIES = 5
export const MAX_PAIRED = 5

export interface PairedBrowser {
  /** SHA-256 of the token, in hex. */
  hash: string
  browser: string
  at: number
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

export class PairingBook {
  private code: { value: string; expires: number; tries: number } | null = null

  constructor(
    private paired: PairedBrowser[],
    private readonly save: (list: PairedBrowser[]) => void
  ) {}

  list(): { browser: string; at: number }[] {
    return this.paired.map((p) => ({ browser: p.browser, at: p.at }))
  }

  /**
   * True when a new pairing of this browser name would pass the limit. A browser with the same
   * name replaces its old entry, so it never counts twice.
   */
  isFull(browser: string): boolean {
    return this.paired.filter((p) => p.browser !== browser).length >= MAX_PAIRED
  }

  /** Open a pairing window. A new code replaces the old one. */
  startPairing(now: number): { code: string; expires: number } {
    const value = String(randomInt(0, 1_000_000)).padStart(6, '0')
    this.code = { value, expires: now + CODE_TTL_MS, tries: 0 }
    return { code: value, expires: this.code.expires }
  }

  stopPairing(): void {
    this.code = null
  }

  /**
   * Check the code of the popup. Returns a new token, or null. A wrong code uses one of 5 tries,
   * and the 5th wrong code closes the pairing window.
   */
  pair(code: string, browser: string, now: number): string | null {
    const c = this.code
    if (!c || now > c.expires) {
      this.code = null
      return null
    }
    c.tries++
    const ok = code.length === c.value.length && safeEqual(code, c.value)
    if (!ok) {
      if (c.tries >= MAX_CODE_TRIES) this.code = null
      return null
    }
    // At the limit, the code stays valid: the user can unpair, then try again.
    if (this.isFull(browser)) return null
    this.code = null
    const token = randomBytes(32).toString('hex')
    this.paired = [
      ...this.paired.filter((p) => p.browser !== browser),
      { hash: sha(token), browser, at: now }
    ]
    this.save(this.paired)
    return token
  }

  /** True when the token belongs to a paired browser. */
  verify(token: string): boolean {
    const h = sha(token)
    return this.paired.some((p) => safeEqual(p.hash, h))
  }

  /** Forget every browser. Each token stops working. */
  clear(): void {
    this.paired = []
    this.save(this.paired)
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function normalizePaired(raw: unknown): PairedBrowser[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (p): p is PairedBrowser =>
        !!p &&
        typeof p === 'object' &&
        typeof (p as PairedBrowser).hash === 'string' &&
        /^[0-9a-f]{64}$/.test((p as PairedBrowser).hash) &&
        typeof (p as PairedBrowser).browser === 'string' &&
        typeof (p as PairedBrowser).at === 'number'
    )
    .slice(-MAX_PAIRED)
}

/** Read the saved pairings. A missing or corrupt file gives an empty list (review S3). */
export async function readPaired(file: string): Promise<PairedBrowser[]> {
  try {
    return normalizePaired(JSON.parse(await readFile(file, 'utf8')))
  } catch {
    return []
  }
}

/** Write the file in one step: a stop in the middle cannot leave half a file. */
export async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`
  await writeFile(tmp, text, { mode: 0o600 })
  await rename(tmp, file)
}
