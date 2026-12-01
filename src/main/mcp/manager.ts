/**
 * The connections of one job to the MCP servers. A job opens them when it starts (never at app
 * start) and closes them when it ends. A server that fails to connect does not stop the job.
 * The reply of a server is untrusted data. Design: docs/mcp.md.
 */
import { t } from '../../shared/i18n'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import {
  oneLine,
  resultToText,
  listAllTools,
  toToolInfos,
  type McpServerConfig,
  type McpToolInfo
} from '../../shared/mcp'
import { log } from '../log'
import type { ToolBackend } from '../agent/job'
import { getSecret } from '../secret-store'
import { McpOAuthProvider } from './oauth'

const CONNECT_TIMEOUT_MS = 15_000
const CALL_TIMEOUT_MS = 60_000
export const tokenKey = (id: string): string => `mcp:${id}:token`

/** Build the transport of a saved server. A job never starts an OAuth sign-in. */
export async function makeTransport(
  s: McpServerConfig,
  provider?: McpOAuthProvider
): Promise<StreamableHTTPClientTransport | StdioClientTransport> {
  if (s.transport === 'stdio') {
    // No `env`: the SDK passes only a short safe list (PATH, HOME, ...), so the OpenRouter key stays out.
    return new StdioClientTransport({ command: s.command, args: s.args, stderr: 'ignore' })
  }
  if (s.auth === 'oauth') {
    const p = provider ?? new McpOAuthProvider(s.id, 'http://127.0.0.1/callback', '', null)
    return new StreamableHTTPClientTransport(new URL(s.url), { authProvider: p })
  }
  const token = s.auth === 'token' ? await getSecret(tokenKey(s.id)) : null
  if (s.auth === 'token' && !token) throw new Error('The token of this server is missing.')
  return new StreamableHTTPClientTransport(new URL(s.url), {
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : {}
  })
}

export function newClient(): Client {
  return new Client({ name: 'openrobin', version: '0.1.0' }, { capabilities: {} })
}

const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  new Promise<T>((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`${what} took too long.`)), ms)
    p.then(ok, fail).finally(() => clearTimeout(t))
  })

export class McpSession implements ToolBackend {
  private readonly clients = new Map<string, Client>()
  private tools: McpToolInfo[] = []
  /** One text for each server that did not connect. For the log of the job. */
  readonly problems: string[] = []
  /** After `close`, a late connection must close at once: it would leave a process alive. */
  private closed = false

  list(): McpToolInfo[] {
    return this.tools
  }

  constructor(private readonly servers: McpServerConfig[]) {}

  async open(): Promise<void> {
    await this.connectAll(this.servers)
    for (const p of this.problems) log('mcp', 'not connected:', p)
  }

  async connectAll(servers: McpServerConfig[]): Promise<void> {
    await Promise.all(servers.map((s) => this.connectOne(s)))
  }

  private async connectOne(s: McpServerConfig): Promise<void> {
    let client: Client | null = null
    try {
      client = newClient()
      const transport: Transport = await makeTransport(s)
      await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, 'The connection')
      const c = client
      const tools = await withTimeout(
        listAllTools((cursor) => c.listTools(cursor ? { cursor } : undefined)),
        CONNECT_TIMEOUT_MS,
        'The tool list'
      )
      if (this.closed) throw new Error('The job ended before the app connected.')
      this.clients.set(s.id, client)
      this.tools.push(...toToolInfos(s.id, tools, s.trustReadOnly))
    } catch (e) {
      const why = e instanceof UnauthorizedError ? t('mcp.needsSignIn') : (e as Error).message
      this.problems.push(`${s.name}: ${oneLine(why, 160)}`)
      log('mcp', 'connect failed', s.id, oneLine((e as Error).message, 160))
      await client?.close().catch(() => undefined)
    }
  }

  async call(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ text: string; isError: boolean }> {
    const client = this.clients.get(server)
    if (!client) throw new Error('That server is not connected.')
    const r = await client.callTool({ name: tool, arguments: args }, undefined, {
      signal,
      timeout: CALL_TIMEOUT_MS
    })
    return resultToText(r as Parameters<typeof resultToText>[0])
  }

  async close(): Promise<void> {
    this.closed = true
    await Promise.all([...this.clients.values()].map((c) => c.close().catch(() => undefined)))
    this.clients.clear()
    this.tools = []
  }
}
