import { mkdtempSync } from 'node:fs'
import { statSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PairingBook } from '../src/main/browser/pairing'
import { BrowserServer } from '../src/main/browser/server'

let server: BrowserServer | null = null
afterEach(() => {
  server?.stop()
  server = null
})

async function setup(): Promise<{ path: string; book: PairingBook }> {
  const path = join(mkdtempSync(join(tmpdir(), 'or-srv-')), 's.sock')
  const book = new PairingBook([], () => undefined)
  server = new BrowserServer(path, book)
  await server.start()
  return { path, book }
}

/** A fake host: connects, sends lines, and collects the lines that come back. */
function client(
  path: string
): Promise<{ sock: Socket; got: Record<string, unknown>[]; send(o: object): void }> {
  return new Promise((resolve) => {
    const got: Record<string, unknown>[] = []
    const sock = createConnection(path, () =>
      resolve({ sock, got, send: (o) => sock.write(JSON.stringify(o) + '\n') })
    )
    let buf = ''
    sock.on('data', (d) => {
      buf += d.toString()
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        got.push(JSON.parse(buf.slice(0, i)))
        buf = buf.slice(i + 1)
      }
    })
    sock.on('error', () => undefined)
  })
}
const wait = (ms = 80): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('browser server', () => {
  it('uses a socket file that only the user can open', async () => {
    const { path } = await setup()
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('pairs with a code, then accepts the token', async () => {
    const { path, book } = await setup()
    const { code } = book.startPairing(Date.now())
    const a = await client(path)
    a.send({ t: 'hello', browser: 'chrome', pair: code })
    await wait()
    const token = (a.got[0] as { token: string }).token
    expect(a.got[0]).toMatchObject({ t: 'welcome' })
    expect(server?.connectedCount()).toBe(1)
    const b = await client(path)
    b.send({ t: 'hello', browser: 'chrome', token })
    await wait()
    expect(b.got[0]).toEqual({ t: 'welcome' })
    expect(server?.connectedCount()).toBe(2)
  })

  it('refuses a wrong token and a wrong code, and runs no command for them', async () => {
    const { path, book } = await setup()
    book.startPairing(Date.now())
    const a = await client(path)
    a.send({ t: 'hello', browser: 'x', token: 'bad' })
    const b = await client(path)
    b.send({ t: 'hello', browser: 'x', pair: '999999' })
    await wait()
    expect(a.got[0]).toMatchObject({ t: 'denied' })
    expect(b.got[0]).toMatchObject({ t: 'denied' })
    expect(server?.connectedCount()).toBe(0)
    await expect(server!.request({ cmd: 'read' }, new AbortController().signal)).rejects.toThrow(
      'No paired browser'
    )
  })

  it('drops a connection that sends a message before the hello', async () => {
    const { path } = await setup()
    const a = await client(path)
    a.send({ t: 'result', id: 1, ok: true })
    await wait()
    expect(a.sock.destroyed).toBe(true)
  })

  it('sends a command to the browser and returns its answer', async () => {
    const { path, book } = await setup()
    const a = await client(path)
    const token = book.pair(book.startPairing(1).code, 'chrome', 2)!
    a.send({ t: 'hello', browser: 'chrome', token })
    await wait()
    const p = server!.request({ cmd: 'read' }, new AbortController().signal)
    await wait()
    const cmd = a.got.find((m) => m['t'] === 'cmd') as { id: number }
    a.send({ t: 'result', id: cmd.id, ok: true, data: { url: 'https://a.example/' } })
    await expect(p).resolves.toEqual({ url: 'https://a.example/' })
  })

  it('turns an error result into a rejection, and an abort into a stop', async () => {
    const { path, book } = await setup()
    const a = await client(path)
    a.send({ t: 'hello', browser: 'chrome', token: book.pair(book.startPairing(1).code, 'c', 2)! })
    await wait()
    const p = server!.request({ cmd: 'read' }, new AbortController().signal)
    await wait()
    const id = (a.got.find((m) => m['t'] === 'cmd') as { id: number }).id
    a.send({ t: 'result', id, ok: false, error: 'The page changed.' })
    await expect(p).rejects.toThrow('The page changed.')
    const ctl = new AbortController()
    const q = server!.request({ cmd: 'read' }, ctl.signal)
    ctl.abort()
    await expect(q).rejects.toThrow('stopped')
  })

  it('uses the browser that had the focus last', async () => {
    const { path, book } = await setup()
    const mk = async (name: string): Promise<Awaited<ReturnType<typeof client>>> => {
      const c = await client(path)
      c.send({ t: 'hello', browser: name, token: book.pair(book.startPairing(1).code, name, 2)! })
      await wait(40)
      return c
    }
    const a = await mk('chrome')
    const b = await mk('firefox')
    await wait(20)
    a.send({ t: 'focus' })
    await wait()
    void server!.request({ cmd: 'read' }, new AbortController().signal).catch(() => undefined)
    await wait()
    expect(a.got.some((m) => m['t'] === 'cmd')).toBe(true)
    expect(b.got.some((m) => m['t'] === 'cmd')).toBe(false)
  })
})
