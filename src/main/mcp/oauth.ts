/**
 * OAuth for an HTTP MCP server. The user signs in from Settings only: a job never opens a browser.
 * The browser comes back to a loopback address (RFC 8252) that exists until the sign-in ends.
 * The tokens live in the secret store. Design: docs/mcp.md.
 */
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js'
import { getSecret, setSecret } from '../secret-store'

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
      throw new Error(
        'This server needs a sign-in. Open Settings › Browser and apps and press Sign in.'
      )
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
