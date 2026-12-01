/**
 * The link to the browser extension. The native messaging host (host.mjs) connects to a Unix
 * socket in a private folder: the app opens no network port. A browser must pair first (a code
 * that the user reads in Settings), then it shows a token on each connect.
 * All text from the extension is untrusted data. Design: docs/browser-extension.md.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, unlinkSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import {
  MAX_LINE,
  parseFromExtension,
  type FromExtension,
  type ToExtension
} from '../../shared/browser'
import { log } from '../log'
import { MAX_PAIRED, type PairingBook } from './pairing'

const HELLO_WAIT_MS = 5000
const REQUEST_TIMEOUT_MS = 30_000

/**
 * The socket path. It is per data folder. With no `XDG_RUNTIME_DIR` it goes in the data folder,
 * which `initBrowser` makes private (mode 0700). It never goes in a shared folder such as `/tmp`,
 * where another user could bind the path first (review S2).
 */
export function socketPath(userData: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env['OPENROBIN_BROWSER_SOCKET']
  if (override) return override
  const runtime = env['XDG_RUNTIME_DIR']
  if (!runtime) return join(userData, 'browser.sock')
  const id = createHash('sha256').update(userData).digest('hex').slice(0, 10)
  return join(runtime, `openrobin-${id}.sock`)
}

interface Conn {
  sock: Socket
  browser: string
  authed: boolean
  lastFocus: number
}

type Pending = {
  conn: Conn
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

export class BrowserServer {
  private server: Server | null = null
  private readonly conns = new Set<Conn>()
  private readonly pending = new Map<number, Pending>()
  private nextId = 1

  constructor(
    private readonly path: string,
    private readonly book: PairingBook,
    private readonly now: () => number = Date.now
  ) {}

  start(): Promise<void> {
    if (existsSync(this.path)) unlinkSync(this.path)
    const server = createServer((sock) => this.accept(sock))
    this.server = server
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.path, () => {
        // Only the user may connect.
        chmodSync(this.path, 0o600)
        resolve()
      })
    })
  }

  stop(): void {
    for (const c of this.conns) c.sock.destroy()
    this.server?.close()
    this.server = null
    if (existsSync(this.path)) unlinkSync(this.path)
  }

  /** Close every connection. Used when the user unpairs: a token that is gone must not stay in use. */
  disconnectAll(): void {
    for (const c of this.conns) c.sock.destroy()
  }

  /** The number of paired browsers that are connected now. */
  connectedCount(): number {
    return [...this.conns].filter((c) => c.authed).length
  }

  private accept(sock: Socket): void {
    const conn: Conn = { sock, browser: '', authed: false, lastFocus: 0 }
    this.conns.add(conn)
    const hello = setTimeout(() => !conn.authed && sock.destroy(), HELLO_WAIT_MS)
    let buf = ''
    sock.setEncoding('utf8')
    sock.on('data', (chunk: string) => {
      buf += chunk
      if (buf.length > MAX_LINE * 2) return sock.destroy()
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        if (line.length > MAX_LINE) return sock.destroy()
        const msg = parseFromExtension(line)
        if (msg) this.onMessage(conn, msg)
      }
    })
    sock.on('error', () => undefined)
    sock.on('close', () => {
      clearTimeout(hello)
      this.conns.delete(conn)
      for (const [id, p] of this.pending) {
        if (p.conn !== conn) continue
        clearTimeout(p.timer)
        this.pending.delete(id)
        p.reject(new Error('The browser disconnected.'))
      }
    })
  }

  private send(conn: Conn, msg: ToExtension): void {
    if (!conn.sock.destroyed) conn.sock.write(JSON.stringify(msg) + '\n')
  }

  private onMessage(conn: Conn, msg: FromExtension): void {
    if (msg.t === 'hello') {
      if (conn.authed) return
      conn.browser = msg.browser
      if (msg.token && this.book.verify(msg.token)) {
        conn.authed = true
        conn.lastFocus = this.now()
        log('browser', 'connected', conn.browser)
        return this.send(conn, { t: 'welcome' })
      }
      if (msg.pair && this.book.isFull(msg.browser)) {
        log('browser', 'refused: limit', conn.browser)
        this.send(conn, {
          t: 'denied',
          reason: `OpenRobin pairs at most ${MAX_PAIRED} browsers. Press Unpair all in Settings, then pair again.`
        })
        return void conn.sock.end()
      }
      if (msg.pair) {
        const token = this.book.pair(msg.pair, msg.browser, this.now())
        if (token) {
          conn.authed = true
          conn.lastFocus = this.now()
          log('browser', 'paired', conn.browser)
          return this.send(conn, { t: 'welcome', token })
        }
      }
      log('browser', 'refused', conn.browser)
      this.send(conn, { t: 'denied', reason: 'Not paired. Press Pair in OpenRobin Settings.' })
      return void conn.sock.end()
    }
    // Every other message needs a paired browser.
    if (!conn.authed) {
      conn.sock.destroy()
      return
    }
    if (msg.t === 'focus') conn.lastFocus = this.now()
    if (msg.t === 'result') {
      const p = this.pending.get(msg.id)
      if (!p || p.conn !== conn) return
      clearTimeout(p.timer)
      this.pending.delete(msg.id)
      if (msg.ok) p.resolve(msg.data)
      else p.reject(new Error(msg.error || 'The browser refused.'))
    }
  }

  /** Send a command to the browser that had the focus last. Rejects on a timeout or an abort. */
  request(
    cmd: DistributiveOmit<Extract<ToExtension, { t: 'cmd' }>, 't' | 'id'>,
    signal: AbortSignal
  ): Promise<unknown> {
    const conn = [...this.conns]
      .filter((c) => c.authed)
      .sort((a, b) => b.lastFocus - a.lastFocus)[0]
    if (!conn) return Promise.reject(new Error('No paired browser is connected.'))
    if (signal.aborted) return Promise.reject(new Error('stopped'))
    const id = this.nextId++
    return new Promise<unknown>((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        this.pending.delete(id)
      }
      const onAbort = (): void => (done(), reject(new Error('stopped')))
      const timer = setTimeout(
        () => (done(), reject(new Error('The browser did not answer in time.'))),
        REQUEST_TIMEOUT_MS
      )
      signal.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        conn,
        resolve: (v) => (done(), resolve(v)),
        reject: (e) => (done(), reject(e)),
        timer
      })
      this.send(conn, { t: 'cmd', id, ...cmd } as ToExtension)
    })
  }
}

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never
