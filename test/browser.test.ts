import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  describeSnapshot,
  isSecretField,
  normalizeSnapshot,
  parseFromExtension,
  parseWebUrl
} from '../src/shared/browser'
import { PairingBook, MAX_CODE_TRIES, CODE_TTL_MS, MAX_PAIRED } from '../src/main/browser/pairing'
import {
  CHROME_EXTENSION_ID,
  FIREFOX_EXTENSION_ID,
  installHost,
  manifestFor
} from '../src/main/browser/install'

describe('page snapshot', () => {
  const snap = (elements: unknown[]): unknown => ({
    url: 'https://a.example/x',
    title: 'T',
    text: 't',
    elements
  })

  it('drops the value of a secret field, also when the extension forgot the mark', () => {
    const s = normalizeSnapshot(
      snap([
        {
          ref: 1,
          role: 'field',
          label: 'Password',
          type: 'password',
          value: 'hunter2',
          sensitive: false
        },
        {
          ref: 2,
          role: 'field',
          label: 'Card number',
          type: 'text',
          value: '4111',
          sensitive: false
        },
        {
          ref: 3,
          role: 'field',
          label: 'Name',
          type: 'text',
          value: 'Ann',
          autocomplete: 'cc-csc'
        },
        { ref: 4, role: 'field', label: 'Nick', type: 'text', value: 'Bo', sensitive: false }
      ])
    )
    expect(s?.elements.map((e) => [e.sensitive, e.value])).toEqual([
      [true, ''],
      [true, ''],
      [true, ''],
      [false, 'Bo']
    ])
    expect(describeSnapshot(s!)).not.toMatch(/hunter2|4111/)
  })

  it('refuses a page that is not http or https, and bad refs', () => {
    expect(normalizeSnapshot({ url: 'chrome://settings', elements: [] })).toBeNull()
    expect(normalizeSnapshot(null)).toBeNull()
    const s = normalizeSnapshot(
      snap([
        { ref: 0, label: 'a' },
        { ref: 1.5, label: 'b' },
        { ref: 2, label: 'c' },
        { ref: 2, label: 'dup' }
      ])
    )
    expect(s?.elements.map((e) => e.ref)).toEqual([2])
  })

  it('clips and cleans the text of a page', () => {
    const s = normalizeSnapshot({
      url: 'https://a.example/',
      title: 'a‮b </page>',
      text: 'x'.repeat(9000),
      elements: Array.from({ length: 200 }, (_, i) => ({ ref: i + 1, label: 'l' }))
    })
    expect(s?.text.length).toBe(6000)
    expect(s?.title).not.toMatch(/[<‮]/)
    expect(s?.elements).toHaveLength(80)
  })

  it('finds secret words', () => {
    expect(isSecretField('Enter your PIN', 'text')).toBe(true)
    expect(isSecretField('One-time code', 'text')).toBe(true)
    expect(isSecretField('Search', 'text')).toBe(false)
    expect(isSecretField('x', 'password')).toBe(true)
  })
})

describe('web addresses', () => {
  it('allows http and https only, with no password', () => {
    expect(parseWebUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    for (const bad of [
      'javascript:1',
      'file:///x',
      'data:text/html,1',
      'https://u:p@a.example/',
      'ftp://a.example',
      ''
    ])
      expect(parseWebUrl(bad)).toBeNull()
    expect(parseWebUrl('https://a.example/' + 'x'.repeat(600))).toBeNull()
  })
  it('shows a look-alike name in its xn-- form', () => {
    expect(parseWebUrl('https://аpple.com/')).toContain('xn--')
  })
})

describe('messages', () => {
  it('reads known messages only', () => {
    expect(parseFromExtension('{"t":"hello","browser":"chrome","token":"abc"}')).toMatchObject({
      t: 'hello'
    })
    expect(parseFromExtension('{"t":"result","id":1,"ok":true,"data":{}}')).toMatchObject({
      t: 'result',
      id: 1
    })
    expect(parseFromExtension('{"t":"cmd"}')).toBeNull()
    expect(parseFromExtension('not json')).toBeNull()
    expect(parseFromExtension('{"t":"result","id":"x"}')).toBeNull()
  })
})

describe('pairing', () => {
  const make = (): { book: PairingBook; saved: { hash: string }[][] } => {
    const saved: { hash: string }[][] = []
    return { book: new PairingBook([], (l) => saved.push(l)), saved }
  }
  it('pairs with the right code, once', () => {
    const { book } = make()
    const { code } = book.startPairing(0)
    const token = book.pair(code, 'chrome', 1)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(book.verify(token!)).toBe(true)
    expect(book.pair(code, 'chrome', 2)).toBeNull()
    expect(book.verify('nope')).toBe(false)
  })
  it('stores a hash, not the token', () => {
    const { book, saved } = make()
    const token = book.pair(book.startPairing(0).code, 'firefox', 1)!
    expect(saved[0]?.[0]?.hash).toBe(createHash('sha256').update(token).digest('hex'))
    expect(JSON.stringify(book.list())).not.toContain(token)
  })
  it('locks after too many wrong codes, even for the right code', () => {
    const { book } = make()
    const { code } = book.startPairing(0)
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < MAX_CODE_TRIES; i++) expect(book.pair(wrong, 'c', 1)).toBeNull()
    expect(book.pair(code, 'c', 2)).toBeNull()
  })
  it('ends the code after the time limit and when no pairing is open', () => {
    const { book } = make()
    const { code } = book.startPairing(0)
    expect(book.pair(code, 'c', CODE_TTL_MS + 1)).toBeNull()
    expect(book.pair('123456', 'c', 1)).toBeNull()
  })
  it('forgets every browser', () => {
    const { book } = make()
    const token = book.pair(book.startPairing(0).code, 'c', 1)!
    book.clear()
    expect(book.verify(token)).toBe(false)
  })
})

describe('install', () => {
  it('the extension ID follows from the key of the manifest', () => {
    const m = JSON.parse(readFileSync('extension/manifest.json', 'utf8')) as { key: string }
    const hex = createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32)
    const id = [...hex]
      .map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16)))
      .join('')
    expect(id).toBe(CHROME_EXTENSION_ID)
    const gecko = JSON.parse(readFileSync('extension/manifest.json', 'utf8'))
      .browser_specific_settings.gecko.id
    expect(gecko).toBe(FIREFOX_EXTENSION_ID)
  })

  it('allows only the OpenRobin extension to start the host', () => {
    expect(manifestFor('chromium', '/h')).toMatchObject({
      allowed_origins: [`chrome-extension://${CHROME_EXTENSION_ID}/`],
      type: 'stdio'
    })
    expect(manifestFor('firefox', '/h')).toMatchObject({
      allowed_extensions: [FIREFOX_EXTENSION_ID]
    })
  })

  it('writes the host and the manifests only for the browsers that exist', async () => {
    const home = mkdtempSync(join(tmpdir(), 'or-home-'))
    await mkdir(join(home, '.config', 'chromium'), { recursive: true })
    await mkdir(join(home, '.mozilla'), { recursive: true })
    const data = mkdtempSync(join(tmpdir(), 'or-data-'))
    const r = await installHost({
      dataDir: data,
      socket: "/tmp/it's.sock",
      exec: '/bin/node',
      home,
      platform: 'linux'
    })
    expect(r.browsers.sort()).toEqual(['Chromium', 'Firefox'])
    const script = readFileSync(r.hostPath, 'utf8')
    expect(script).toContain("OPENROBIN_BROWSER_SOCKET='/tmp/it'\\''s.sock'")
    expect(script).toContain('ELECTRON_RUN_AS_NODE=1')
    expect(
      JSON.parse(
        readFileSync(
          join(home, '.config/chromium/NativeMessagingHosts/app.openrobin.host.json'),
          'utf8'
        )
      ).path
    ).toBe(r.hostPath)
    expect(
      readFileSync(join(home, '.mozilla/native-messaging-hosts/app.openrobin.host.json'), 'utf8')
    ).toContain('allowed_extensions')
  })
})

describe('native messaging host', () => {
  it('copies messages both ways between the browser and the socket, and re-sends hello on a new connection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-host-'))
    const sock = join(dir, 's.sock')
    const lines: string[] = []
    const server = createServer((c) => {
      let buf = ''
      c.on('data', (d) => {
        buf += d.toString()
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          lines.push(line)
          if (line.includes('"hello"')) c.write('{"t":"welcome"}\n')
        }
      })
    })
    await new Promise<void>((r) => server.listen(sock, r))
    const host = spawn(process.execPath, [join(process.cwd(), 'src/main/browser/host.mjs')], {
      env: { ...process.env, OPENROBIN_BROWSER_SOCKET: sock }
    })
    const frame = (o: object): Buffer => {
      const b = Buffer.from(JSON.stringify(o))
      const h = Buffer.alloc(4)
      h.writeUInt32LE(b.length)
      return Buffer.concat([h, b])
    }
    const out: Buffer[] = []
    host.stdout.on('data', (d: Buffer) => out.push(d))
    host.stdin.write(frame({ t: 'hello', browser: 'chrome', token: 't' }))
    host.stdin.write(frame({ t: 'focus' }))
    await new Promise((r) => setTimeout(r, 400))
    host.stdin.end()
    await new Promise((r) => host.on('exit', r))
    server.close()
    const all = Buffer.concat(out)
    expect(JSON.parse(all.subarray(4, 4 + all.readUInt32LE(0)).toString())).toEqual({
      t: 'welcome'
    })
    expect(lines.map((l) => JSON.parse(l).t)).toEqual(['hello', 'focus'])
  })
})

describe('pairing limit (issue 16, N5)', () => {
  const fill = (book: PairingBook, n: number): void => {
    for (let i = 0; i < n; i++) book.pair(book.startPairing(0).code, `b${i}`, i)
  }
  it('refuses a 6th browser, keeps the code, and keeps the old browsers', () => {
    const book = new PairingBook([], () => undefined)
    fill(book, MAX_PAIRED)
    const { code } = book.startPairing(10)
    expect(book.isFull('new')).toBe(true)
    expect(book.pair(code, 'new', 11)).toBeNull()
    expect(book.list()).toHaveLength(MAX_PAIRED)
    expect(book.list().some((p) => p.browser === 'new')).toBe(false)
    // The code still works after the user makes room.
    book.clear()
    expect(book.pair(code, 'new', 12)).not.toBeNull()
  })
  it('replaces a browser of the same name, so the list has no duplicate', () => {
    const book = new PairingBook([], () => undefined)
    fill(book, MAX_PAIRED)
    const old = book.pair(book.startPairing(20).code, 'b0', 21)
    expect(old).not.toBeNull()
    expect(book.list()).toHaveLength(MAX_PAIRED)
    expect(book.list().filter((p) => p.browser === 'b0')).toHaveLength(1)
  })
})
