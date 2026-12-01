/** The settings window talks to these handlers to add, test and sign in to MCP servers. */
import { shell } from 'electron'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import type { KeyTestResult, McpServerDraft, McpServerView } from '../../shared/ipc'
import {
  normalizeServer,
  MAX_SERVERS,
  oneLine,
  parseServerUrl,
  splitCommand,
  type McpServerConfig
} from '../../shared/mcp'
import { deleteSecrets, getSecret, setSecret } from '../secret-store'
import { McpSession, newClient, tokenKey } from './manager'
import { LoopbackCatcher } from './loopback'
import { McpOAuthProvider, oauthKey } from './oauth'
import { getServers, saveServers } from './store'

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)

function newId(name: string): string {
  const base = slug(name) || 'server'
  const taken = new Set(getServers().map((s) => s.id))
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`
    if (!taken.has(id)) return id
  }
}

export async function listServers(): Promise<McpServerView[]> {
  return Promise.all(
    getServers().map(async (s) => ({
      ...s,
      hasSecret:
        s.transport === 'http' && s.auth !== 'none'
          ? (await getSecret(s.auth === 'token' ? tokenKey(s.id) : oauthKey(s.id))) !== null
          : false
    }))
  )
}

export async function saveServer(d: McpServerDraft): Promise<string | null> {
  if (getServers().length >= MAX_SERVERS) return `You can add up to ${MAX_SERVERS} apps.`
  const id = newId(d.name)
  const target = String(d.target ?? '').trim()
  let draft: unknown
  if (/^https?:\/\//i.test(target)) {
    if (!parseServerUrl(target)) return 'Use an https:// address. http:// works only for localhost.'
    draft = { id, name: d.name, transport: 'http', url: target, auth: d.auth }
  } else {
    const cmd = splitCommand(target)
    if (!cmd) return 'Write a command or an address.'
    draft = { id, name: d.name, transport: 'stdio', ...cmd }
  }
  const server = normalizeServer(draft)
  if (!server) return 'The name, the command or the address is not valid.'
  if (server.transport === 'http' && server.auth === 'token') {
    if (!d.token?.trim()) return 'Write the token.'
    try {
      await setSecret(tokenKey(id), d.token.trim())
    } catch (e) {
      return (e as Error).message
    }
  }
  await saveServers([...getServers(), server])
  return null
}

/** Set "Trust read-only marks" of one server. Off is the safe default. */
export async function setTrust(id: unknown, trust: unknown): Promise<void> {
  const s = find(id)
  if (!s) return
  await saveServers(
    getServers().map((o) => (o === s ? { ...o, trustReadOnly: trust === true } : o))
  )
}

export async function removeServer(id: string): Promise<void> {
  await saveServers(getServers().filter((s) => s.id !== id))
  await deleteSecrets(`mcp:${id}:`)
}

function find(id: unknown): McpServerConfig | undefined {
  return getServers().find((s) => s.id === id)
}

/** Connect once and count the tools. This is an action of the user, so a stdio command may start. */
export async function testServer(id: unknown): Promise<KeyTestResult> {
  const s = find(id)
  if (!s) return { ok: false, message: 'That server does not exist.' }
  const session = new McpSession([s])
  try {
    await session.connectAll([s])
    const tools = session.list()
    if (session.problems.length) return { ok: false, message: session.problems[0] ?? 'Failed.' }
    const ro = tools.filter((t) => t.readOnly).length
    return {
      ok: true,
      message: s.trustReadOnly
        ? `Connected. ${tools.length} tools, ${ro} read-only. Those ${ro} run without a question.`
        : `Connected. ${tools.length} tools, ${ro} read-only. Each call asks you first.`
    }
  } finally {
    await session.close()
  }
}

export async function signIn(id: unknown): Promise<KeyTestResult> {
  const s = find(id)
  if (!s || s.transport !== 'http' || s.auth !== 'oauth') {
    return { ok: false, message: 'That server does not use a sign-in.' }
  }
  const catcher = new LoopbackCatcher()
  const clients: { close(): Promise<void> }[] = []
  // A failed or cancelled sign-in must not remove the tokens that worked (review N1).
  const backup = await getSecret(oauthKey(s.id))
  let signedIn = false
  try {
    const redirect = await catcher.listen()
    // The saved client holds the old random port. A new sign-in registers again.
    await deleteSecrets(oauthKey(s.id))
    const provider = new McpOAuthProvider(s.id, redirect, catcher.state, (u) => {
      void shell.openExternal(u.toString())
    })
    const open = (): { t: StreamableHTTPClientTransport; c: ReturnType<typeof newClient> } => {
      const t = new StreamableHTTPClientTransport(new URL(s.url), { authProvider: provider })
      const c = newClient()
      clients.push(c)
      return { t, c }
    }
    const first = open()
    try {
      await first.c.connect(first.t)
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) throw e
      // The code goes to the same transport that started the sign-in.
      await first.t.finishAuth(await catcher.code)
      const again = open()
      await again.c.connect(again.t)
    }
    signedIn = true
    return { ok: true, message: 'Signed in.' }
  } catch (e) {
    return { ok: false, message: oneLine((e as Error).message, 200) }
  } finally {
    catcher.close()
    if (!signedIn && backup !== null) await setSecret(oauthKey(s.id), backup).catch(() => undefined)
    await Promise.all(clients.map((c) => c.close().catch(() => undefined)))
  }
}
