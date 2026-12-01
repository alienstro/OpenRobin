/**
 * MCP app connections: the saved servers, the tools that they offer and the rules about them.
 * This file has no Electron imports, so the unit tests can run it. Design: docs/mcp.md.
 */
import { t } from './i18n'

export const MCP_AUTH = ['none', 'token', 'oauth'] as const
export type McpAuth = (typeof MCP_AUTH)[number]

/**
 * A saved server. It holds no secret: the token and the OAuth data live in the secret store.
 * `trustReadOnly` is off by default: a read-only mark is a hint from the server, not a promise.
 */
export type McpServerConfig = { id: string; name: string; trustReadOnly: boolean } & (
  | { transport: 'stdio'; command: string; args: string[] }
  | { transport: 'http'; url: string; auth: McpAuth }
)

/** The tool of a server, as the app keeps it. The model never sets `readOnly`. */
export interface McpToolInfo {
  server: string
  name: string
  description: string
  /** JSON text of the input schema, clipped. */
  schema: string
  /**
   * The tool skips the prompt. It is true only when the tool has `readOnlyHint` AND the user
   * trusts the read-only marks of this server. A missing mark means false.
   */
  readOnly: boolean
}

export const MAX_SERVERS = 12
const MAX_NAME = 40
const MAX_ARG = 400
const MAX_ARGS = 40
export const MAX_TOOL_DESCRIPTION = 240
export const MAX_TOOL_SCHEMA = 600
export const MAX_TOOL_RESULT = 4000
export const MAX_TOOL_ARGS = 600
export const MAX_TOOL_LIST = 12_000

/** Control (Cc), format (Cf, such as zero-width and bidi), line and paragraph separators. */
export const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

/** One line of plain text with a limit. Tool names, descriptions and results go through this. */
export function oneLine(s: unknown, n: number): string {
  if (typeof s !== 'string') return ''
  return (
    s
      .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
      .trim()
      // `<` becomes a look-alike, so a text cannot close the data block of the prompt.
      .replace(/</g, '‹')
      .slice(0, n)
      // The cut can end after a space. The extension trims last too (review S10).
      .trim()
  )
}

/** A result text: it keeps line breaks, drops hidden characters and has a limit. */
export function resultText(s: string, n: number = MAX_TOOL_RESULT): string {
  // `<` becomes a look-alike, so a result cannot close the data block of the prompt.
  const clean = s
    .replace(/[\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/[^\P{Cc}\n\t]/gu, ' ')
    .replace(/</g, '‹')
  return clean.length > n ? `${clean.slice(0, n)}… (cut)` : clean
}

/** True when the server marks the tool as read-only. The mark is a hint, so it is not enough alone. */
export const isReadOnlyTool = (annotations: unknown): boolean =>
  !!annotations &&
  typeof annotations === 'object' &&
  (annotations as Record<string, unknown>)['readOnlyHint'] === true

/** The id of a server in the model's actions: a short word. */
export const SERVER_ID = /^[a-z0-9][a-z0-9_-]{0,23}$/

/** Read the saved servers from untrusted JSON. A bad entry is dropped. */
export function normalizeServers(raw: unknown): McpServerConfig[] {
  if (!Array.isArray(raw)) return []
  const out: McpServerConfig[] = []
  for (const item of raw) {
    const s = normalizeServer(item)
    if (s && !out.some((o) => o.id === s.id)) out.push(s)
    if (out.length >= MAX_SERVERS) break
  }
  return out
}

export function normalizeServer(raw: unknown): McpServerConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o['id'] === 'string' && SERVER_ID.test(o['id']) ? o['id'] : ''
  const name = oneLine(o['name'], MAX_NAME)
  if (!id || !name) return null
  const trustReadOnly = o['trustReadOnly'] === true
  if (o['transport'] === 'stdio') {
    const command = typeof o['command'] === 'string' ? o['command'].trim() : ''
    if (!command || HIDDEN_CHARS.test(command)) return null
    const args = Array.isArray(o['args'])
      ? o['args']
          .filter((a): a is string => typeof a === 'string' && !HIDDEN_CHARS.test(a))
          .map((a) => a.slice(0, MAX_ARG))
          .slice(0, MAX_ARGS)
      : []
    return { id, name, trustReadOnly, transport: 'stdio', command, args }
  }
  if (o['transport'] === 'http') {
    const url = parseServerUrl(o['url'])
    if (!url) return null
    const auth = MCP_AUTH.find((a) => a === o['auth']) ?? 'none'
    return { id, name, trustReadOnly, transport: 'http', url, auth }
  }
  return null
}

/**
 * The URL of an HTTP server, or null. A token must not cross the network in clear text, so only
 * `https:` is allowed, and `http:` only for the own machine.
 */
export function parseServerUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) {
    u.username = ''
    u.password = ''
    return u.toString()
  }
  return null
}

/** Split a command line the way the settings field shows it: spaces, with "double quotes". */
export function splitCommand(line: string): { command: string; args: string[] } | null {
  const parts = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? '')
  const command = parts.shift()
  return command ? { command, args: parts } : null
}

/** The prompt text of a tool call: the name, the server and all of the arguments. */
export function describeToolCall(server: string, tool: string, argsText: string): string {
  return t('tool.call', { tool, server, args: argsText })
}

/** The tool list for the prompt of the model. Descriptions are data from a server. */
export function describeTools(tools: McpToolInfo[]): string {
  const text = tools
    .map(
      (t) =>
        `- ${t.server}/${t.name}${t.readOnly ? ' (read-only)' : ''}: ${t.description || 'no description'}\n  input: ${t.schema}`
    )
    .join('\n')
  return text.length > MAX_TOOL_LIST ? `${text.slice(0, MAX_TOOL_LIST)}… (cut)` : text
}

export const MAX_TOOLS_PER_SERVER = 40
const TOOL_NAME = /^[\w.-]{1,64}$/

/** A tool as the server lists it. */
export interface RawTool {
  name: string
  description?: string
  inputSchema: unknown
  annotations?: unknown
}

/** Convert the tool list of a server. The names are checked, the texts are clipped to one line. */
export function toToolInfos(
  server: string,
  tools: RawTool[],
  trustReadOnly = false
): McpToolInfo[] {
  return tools
    .filter((t) => TOOL_NAME.test(t.name))
    .slice(0, MAX_TOOLS_PER_SERVER)
    .map((t) => ({
      server,
      name: t.name,
      description: oneLine(t.description, MAX_TOOL_DESCRIPTION),
      schema: oneLine(JSON.stringify(t.inputSchema), MAX_TOOL_SCHEMA),
      readOnly: trustReadOnly && isReadOnlyTool(t.annotations)
    }))
}

/** The text of a tool result and the error mark. Images and other parts become a short note. */
export function resultToText(r: {
  content?: { type: string; text?: string }[]
  isError?: unknown
}): {
  text: string
  isError: boolean
} {
  const text = (r.content ?? [])
    .map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text : `[${c.type} omitted]`))
    .join('\n')
  return { text, isError: r.isError === true }
}

/** Read every page of the tool list, up to the limit of one server. A server may page its tools. */
export async function listAllTools(
  page: (cursor?: string) => Promise<{ tools: RawTool[]; nextCursor?: string }>
): Promise<RawTool[]> {
  const all: RawTool[] = []
  let cursor: string | undefined
  // The page count has a limit too, so a server cannot loop for ever.
  for (let i = 0; i < MAX_TOOLS_PER_SERVER && all.length < MAX_TOOLS_PER_SERVER; i++) {
    const r = await page(cursor)
    all.push(...r.tools)
    cursor = r.nextCursor
    if (!cursor) break
  }
  return all
}
