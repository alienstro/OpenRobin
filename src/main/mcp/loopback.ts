/**
 * Waits for the browser to come back from an OAuth sign-in (RFC 8252 loopback). No Electron import,
 * so the unit tests can run it.
 */
import { t } from '../../shared/i18n'
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'

const SIGN_IN_WAIT_MS = 180_000

/** `listen` gives the redirect address. The `state` is checked, so another page cannot send a code. */
export class LoopbackCatcher {
  readonly state = randomBytes(16).toString('hex')
  private server: Server | null = null
  private timer: NodeJS.Timeout | undefined
  private settle: { ok: (code: string) => void; fail: (e: Error) => void } | null = null
  readonly code = new Promise<string>((ok, fail) => {
    this.settle = { ok, fail }
  })

  async listen(): Promise<string> {
    this.server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1')
      const code = u.searchParams.get('code')
      const good = u.pathname === '/callback' && code && u.searchParams.get('state') === this.state
      res.writeHead(good ? 200 : 400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(good ? t('mcp.callbackOk') : t('mcp.callbackFail'))
      if (good) this.settle?.ok(code)
    })
    await new Promise<void>((ok, fail) => {
      this.server?.once('error', fail)
      this.server?.listen(0, '127.0.0.1', ok)
    })
    this.timer = setTimeout(
      () => this.settle?.fail(new Error('The sign-in took too long.')),
      SIGN_IN_WAIT_MS
    )
    const addr = this.server.address()
    if (!addr || typeof addr === 'string') throw new Error('The sign-in listener did not start.')
    return `http://127.0.0.1:${addr.port}/callback`
  }

  close(): void {
    clearTimeout(this.timer)
    this.server?.close()
    this.server = null
  }
}
