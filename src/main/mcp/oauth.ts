/**
 * OAuth for an HTTP MCP server. The user signs in from Settings only: a job never opens a browser.
 * The browser comes back to a loopback address (RFC 8252) that exists until the sign-in ends.
 * The tokens live in the secret store. Design: docs/mcp.md.
 */
import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js'
import { getSecret, setSecret } from '../secret-store'

const SIGN_IN_WAIT_MS = 180_000
export const oauthKey = (id: string): string => `mcp:${id}:oauth`

interface Saved {
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
}

async function load(id: string): Promise<Saved> {
  try {
    return JSON.parse((await getSecret(oauthKey(id))) ?? '{}') as Saved
  } catch {
    return {}
  }
}

/**
 * Waits for the browser to come back with a code. `redirectUrl` is known after `listen`.
 * `state` is checked, so another web page cannot send a code.
 */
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
      res.end(good ? 'You can close this tab and go back to OpenRobin.' : 'Sign-in failed.')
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

export class McpOAuthProvider implements OAuthClientProvider {
  private verifier = ''

  /**
   * `onAuthorize` opens the page for the user. A job passes null: the provider then refuses to
   * start a sign-in, and the server counts as "not signed in".
   */
  constructor(
    private readonly id: string,
    private readonly redirect: string,
    private readonly state_: string,
    private readonly onAuthorize: ((url: URL) => void) | null
  ) {}

  get redirectUrl(): string {
    return this.redirect
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'OpenRobin',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    }
  }

  state(): string {
    return this.state_
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    return (await load(this.id)).client
  }

  async saveClientInformation(client: OAuthClientInformationMixed): Promise<void> {
    await setSecret(oauthKey(this.id), JSON.stringify({ ...(await load(this.id)), client }))
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    return (await load(this.id)).tokens
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await setSecret(oauthKey(this.id), JSON.stringify({ ...(await load(this.id)), tokens }))
  }

  redirectToAuthorization(url: URL): void {
    if (!this.onAuthorize || !/^https?:$/.test(url.protocol)) {
      throw new Error('This server needs a sign-in. Open Settings › Apps and press Sign in.')
    }
    this.onAuthorize(url)
  }

  saveCodeVerifier(v: string): void {
    this.verifier = v
  }

  codeVerifier(): string {
    return this.verifier
  }
}
