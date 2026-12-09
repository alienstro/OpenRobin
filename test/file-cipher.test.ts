import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isSealed, loadOrCreateKey, open, seal } from '../src/main/file-cipher'

const dir = (): string => mkdtempSync(join(tmpdir(), 'openrobin-cipher-'))

describe('file cipher (ADR 0008: no OS keychain)', () => {
  it('makes a 32-byte key file that only the owner can read', () => {
    const path = join(dir(), 'secret.key')
    const key = loadOrCreateKey(path)
    expect(key.length).toBe(32)
    expect(readFileSync(path).equals(key)).toBe(true)
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('reads the same key again and leaves no temporary file', () => {
    const d = dir()
    const path = join(d, 'secret.key')
    const first = loadOrCreateKey(path)
    expect(loadOrCreateKey(path).equals(first)).toBe(true)
    expect(readdirSync(d)).toEqual(['secret.key'])
  })

  it('refuses a damaged key file, so it never overwrites the key of stored secrets', () => {
    const path = join(dir(), 'secret.key')
    writeFileSync(path, Buffer.alloc(7))
    expect(() => loadOrCreateKey(path)).toThrow(/key file/)
    expect(readFileSync(path).length).toBe(7)
  })

  it('removes a temporary key file that a crash left behind', () => {
    const d = dir()
    writeFileSync(join(d, 'secret.key.123.abcd1234.tmp'), Buffer.alloc(32))
    loadOrCreateKey(join(d, 'secret.key'))
    expect(readdirSync(d)).toEqual(['secret.key'])
  })

  it('makes the key on a file system with no hard links', () => {
    const d = dir()
    const path = join(d, 'secret.key')
    const noLinks = (): never => {
      throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
    }
    const key = loadOrCreateKey(path, noLinks)
    expect(key.length).toBe(32)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(loadOrCreateKey(path, noLinks).equals(key)).toBe(true)
    expect(readdirSync(d)).toEqual(['secret.key'])
  })

  it('opens what it sealed', () => {
    const key = loadOrCreateKey(join(dir(), 'secret.key'))
    expect(open(key, seal(key, 'sk-or-v1-abc'))).toBe('sk-or-v1-abc')
  })

  it('seals the same text differently each time', () => {
    const key = loadOrCreateKey(join(dir(), 'secret.key'))
    expect(seal(key, 'same').equals(seal(key, 'same'))).toBe(false)
  })

  it('rejects a changed byte', () => {
    const key = loadOrCreateKey(join(dir(), 'secret.key'))
    const box = seal(key, 'sk-or-v1-abc')
    box[box.length - 1] ^= 1
    expect(() => open(key, box)).toThrow()
  })

  it('rejects another key', () => {
    const box = seal(loadOrCreateKey(join(dir(), 'a.key')), 'sk-or-v1-abc')
    expect(() => open(loadOrCreateKey(join(dir(), 'b.key')), box)).toThrow()
  })

  it('tells its own format from an old keychain-encrypted file', () => {
    const key = loadOrCreateKey(join(dir(), 'secret.key'))
    expect(isSealed(seal(key, 'x'))).toBe(true)
    expect(isSealed(Buffer.from('v10' + 'old safeStorage bytes'))).toBe(false)
    expect(() => open(key, Buffer.from('v10 old bytes'))).toThrow(/format/)
  })
})

describe('no code path reaches the OS keychain (ADR 0008)', () => {
  it('no main-process file uses Electron safeStorage', () => {
    const main = join(__dirname, '..', 'src', 'main')
    const files = readdirSync(main, { recursive: true }) as string[]
    const users = files.filter(
      (f) => f.endsWith('.ts') && readFileSync(join(main, f), 'utf8').includes('safeStorage')
    )
    expect(users).toEqual([])
  })
})

describe('Electron itself never reaches the OS keychain (ADR 0008)', () => {
  const index = readFileSync(join(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8')
  it('gives Chromium a mock keychain on macOS', () => {
    expect(index).toContain("app.commandLine.appendSwitch('use-mock-keychain')")
  })
  it('gives Chromium the basic password store on Linux', () => {
    expect(index).toContain("app.commandLine.appendSwitch('password-store', 'basic')")
  })
})
