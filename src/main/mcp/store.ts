/** The saved MCP servers. The file holds no secret (see ../secret-store.ts). */
import { app } from 'electron'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeServers, type McpServerConfig } from '../../shared/mcp'

let servers: McpServerConfig[] = []
const file = (): string => join(app.getPath('userData'), 'mcp-servers.json')

export async function loadServers(): Promise<void> {
  try {
    servers = normalizeServers(JSON.parse(await readFile(file(), 'utf8')))
  } catch {
    servers = []
  }
}

export const getServers = (): McpServerConfig[] => servers

export async function saveServers(next: McpServerConfig[]): Promise<void> {
  servers = normalizeServers(next)
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(file(), JSON.stringify(servers, null, 2), { mode: 0o600 })
}
