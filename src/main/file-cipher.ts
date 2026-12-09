/**
 * Secrets encrypted with a key file in the app data folder, with no OS keychain (ADR 0008).
 * Free of Electron imports, so the unit tests can use it.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16
/** Marks our format, so an old keychain-encrypted file is never taken for one. */
const HEADER = Buffer.from('ORK1')

function readKey(path: string): Buffer | null {
  if (!existsSync(path)) return null
  const key = readFileSync(path)
  // Never replace a bad key file: the secrets that it opens would be lost (ADR 0008).
  if (key.length !== KEY_BYTES) throw new Error(`The secret key file is damaged: ${path}`)
  return key
}

function writeKeyFile(file: string): void {
  const fd = openSync(file, 'wx', 0o600)
  try {
    writeFileSync(fd, randomBytes(KEY_BYTES))
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

/** Read the key, or make it once: a temporary file, then a link, so two starts cannot race. */
export function loadOrCreateKey(
  path: string,
  link: (from: string, to: string) => void = linkSync
): Buffer {
  const existing = readKey(path)
  if (existing) return existing
  const folder = dirname(path)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // A crash can leave a temporary copy of a key behind (ADR 0008).
  for (const f of readdirSync(folder)) {
    if (f.startsWith(`${basename(path)}.`) && f.endsWith('.tmp'))
      rmSync(join(folder, f), { force: true })
  }
  const temp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeKeyFile(temp)
    try {
      link(temp, path)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'EEXIST') return loadOrCreateKey(path, link)
      // No hard links on this file system (ADR 0008): 'wx' still never overwrites a key.
      if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'ENOSYS') throw e
      try {
        writeKeyFile(path)
      } catch (e2) {
        if ((e2 as NodeJS.ErrnoException).code !== 'EEXIST') throw e2
      }
    }
  } finally {
    rmSync(temp, { force: true })
  }
  const made = readKey(path)
  if (!made) throw new Error(`The secret key file was not made: ${path}`)
  return made
}

export const isSealed = (box: Buffer): boolean =>
  box.length >= HEADER.length + IV_BYTES + TAG_BYTES &&
  box.subarray(0, HEADER.length).equals(HEADER)

/** AES-256-GCM: header, IV, tag, then the encrypted text. */
export function seal(key: Buffer, text: string): Buffer {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([HEADER, iv, cipher.getAuthTag(), body])
}

export function open(key: Buffer, box: Buffer): string {
  if (!isSealed(box)) throw new Error('The secret is not in the OpenRobin key-file format.')
  const iv = box.subarray(HEADER.length, HEADER.length + IV_BYTES)
  const tag = box.subarray(HEADER.length + IV_BYTES, HEADER.length + IV_BYTES + TAG_BYTES)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const body = box.subarray(HEADER.length + IV_BYTES + TAG_BYTES)
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
}
