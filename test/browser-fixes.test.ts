/* eslint-disable @typescript-eslint/no-explicit-any -- the fake browser API has no type */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { readPaired, writeAtomic } from '../src/main/browser/pairing'
import { socketPath } from '../src/main/browser/server'
import { oneLine } from '../src/shared/mcp'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'or-test-'))

describe('socket path (S2)', () => {
  it('never uses a shared folder when there is no runtime folder', () => {
    expect(socketPath('/home/u/.config/OpenRobin', {})).toBe(
      '/home/u/.config/OpenRobin/browser.sock'
    )
  })
  it('uses the runtime folder of the user when it exists', () => {
    expect(socketPath('/d', { XDG_RUNTIME_DIR: '/run/user/1000' })).toMatch(
      /^\/run\/user\/1000\/openrobin-[0-9a-f]{10}\.sock$/
    )
  })
})

describe('pairing file (S3)', () => {
  it('a corrupt or missing file gives an empty list, not a crash', async () => {
    const dir = tmp()
    expect(await readPaired(join(dir, 'none.json'))).toEqual([])
    writeFileSync(join(dir, 'bad.json'), '{"hash":"ab')
    expect(await readPaired(join(dir, 'bad.json'))).toEqual([])
    rmSync(dir, { recursive: true })
  })
  it('writes the file in one step and leaves no temporary file', async () => {
    const dir = tmp()
    await writeAtomic(join(dir, 'p.json'), '[]')
    expect(readFileSync(join(dir, 'p.json'), 'utf8')).toBe('[]')
    expect(readdirSync(dir)).toEqual(['p.json'])
    rmSync(dir, { recursive: true })
  })
})

/** Load the extension script with a fake browser API and a fake page. */
function loadExtension(token: string | null = null): Record<string, any> {
  const noop = { addListener: () => undefined }
  const port = { onMessage: noop, onDisconnect: noop, postMessage: vi.fn(), disconnect: vi.fn() }
  const store = { remove: vi.fn(async () => undefined), set: vi.fn(async () => undefined) }
  const ctx: Record<string, any> = {
    port,
    store,
    location: { href: 'https://a.example/' },
    document: { activeElement: null, execCommand: vi.fn(() => true) },
    chrome: {
      runtime: {
        connectNative: () => port,
        onMessage: noop,
        onStartup: noop,
        onInstalled: noop
      },
      storage: { local: { get: async () => (token ? { token } : {}), ...store } },
      alarms: { create: () => undefined, onAlarm: noop },
      tabs: {},
      scripting: {},
      permissions: {},
      i18n: { getMessage: (key: string) => key }
    },
    setTimeout,
    clearTimeout
  }
  runInNewContext(readFileSync(join(__dirname, '../extension/background.js'), 'utf8'), ctx)
  return ctx
}

const fakeLink = (label: string): Record<string, any> => ({
  tagName: 'A',
  innerText: label,
  isConnected: true,
  type: undefined,
  placeholder: '',
  labels: null,
  getAttribute: () => null,
  scrollIntoView: () => undefined,
  click: () => undefined,
  getBoundingClientRect: () => ({ width: 10, height: 10, top: 0, bottom: 10 })
})

describe('extension page code', () => {
  it('S10: a label that is cut after a space matches the app', () => {
    const ctx = loadExtension()
    const long = `${'a'.repeat(79)} tail of the label`
    const el = fakeLink(long)
    ctx.document.querySelectorAll = () => [el]
    ctx.getComputedStyle = () => ({ visibility: 'visible', display: 'block' })
    ctx.innerHeight = 800
    const page = ctx.readPage()
    const label: string = page.elements[0].label
    expect(label).toBe('a'.repeat(79))
    // The app cleans the label again. It must give the same text.
    expect(oneLine(label, 80)).toBe(label)
    expect(ctx.actOnPage('click', 1, '', { url: 'https://a.example/', label })).toEqual({
      ok: true
    })
  })

  it('N6: it does not type when the page moved the focus', () => {
    const ctx = loadExtension()
    const el = { ...fakeLink('Note'), isContentEditable: true, focus: () => undefined }
    ctx.__orRefs = new Map([[1, el]])
    ctx.__orLabel = () => 'Note'
    ctx.__orSensitive = () => false
    ctx.document.activeElement = { tagName: 'INPUT' } // another field
    const r = ctx.actOnPage('type', 1, 'hello', { url: 'https://a.example/', label: 'Note' })
    expect(r.error).toBe('errFocus')
    expect(ctx.document.execCommand).not.toHaveBeenCalled()
  })

  it('S11: a denied pairing code keeps the token that works', async () => {
    const ctx = loadExtension('good-token')
    await new Promise((r) => setTimeout(r, 10)) // the first connect sends a token hello
    await ctx.connect('123456') // a pairing hello
    await ctx.onMessage({ t: 'denied', reason: 'wrong code' })
    expect(ctx.store.remove).not.toHaveBeenCalled()
  })

  it('S11: a denied token hello removes the token', async () => {
    const ctx = loadExtension('old-token')
    await new Promise((r) => setTimeout(r, 10))
    await ctx.onMessage({ t: 'denied', reason: 'unknown token' })
    expect(ctx.store.remove).toHaveBeenCalledWith('token')
  })
})

describe('native host (S11)', () => {
  it('a hello in the reconnect wait opens one socket, not two', async () => {
    const dir = tmp()
    const path = join(dir, 'h.sock')
    const child = spawn(process.execPath, [join(__dirname, '../src/main/browser/host.mjs')], {
      env: { ...process.env, OPENROBIN_BROWSER_SOCKET: path },
      stdio: ['pipe', 'ignore', 'ignore']
    })
    const frame = (o: object): Buffer => {
      const b = Buffer.from(JSON.stringify(o))
      const h = Buffer.alloc(4)
      h.writeUInt32LE(b.length)
      return Buffer.concat([h, b])
    }
    const hello = frame({ t: 'hello', browser: 'chrome', pair: '123456' })
    let connections = 0
    const server = createServer((s) => {
      connections++
      s.on('error', () => undefined)
    })
    try {
      child.stdin.write(hello) // no app yet: the connect fails and the host waits
      await new Promise((r) => setTimeout(r, 300))
      await new Promise<void>((r) => server.listen(path, r))
      child.stdin.write(hello) // the new code comes during the wait
      await new Promise((r) => setTimeout(r, 2500)) // longer than the first wait
      expect(connections).toBe(1)
    } finally {
      child.kill()
      server.close()
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    }
  }, 10_000)
})

describe('Firefox extension build (issue 16)', () => {
  it('drops the Chromium key and the service worker, and keeps the rest', async () => {
    // @ts-expect-error The script is plain JavaScript with no type file.
    const { firefoxManifest } = await import('../scripts/firefox-extension.mjs')
    const m = JSON.parse(readFileSync(join(__dirname, '../extension/manifest.json'), 'utf8'))
    const f = firefoxManifest(m)
    expect(f.key).toBeUndefined()
    expect(f.background.service_worker).toBeUndefined()
    expect(f.background.scripts).toEqual(['background.js'])
    expect(f.browser_specific_settings.gecko.id).toBe('openrobin@openrobin.app')
    expect(m.key).toBeTruthy() // the Chromium manifest keeps its key
  })
})
