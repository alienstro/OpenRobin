/**
 * "Install the browser link": write the host program and the native messaging manifests, so the
 * browser can start the host. It writes into the config folders of the browsers that exist. The
 * extension ID is fixed by the `key` in extension/manifest.json. Design: docs/browser-extension.md.
 */
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import hostSource from './host.mjs?raw'

export const HOST_NAME = 'app.openrobin.host'
/** Derived from the `key` of extension/manifest.json (a test checks it). */
export const CHROME_EXTENSION_ID = 'bhjmjdgkpfihemjipoagpamjjkfjggkh'
export const FIREFOX_EXTENSION_ID = 'openrobin@openrobin.app'

interface Target {
  browser: string
  /** The browser config folder. It must exist: then the browser is installed. */
  config: string
  /** Where the manifest goes (relative to the config folder, or absolute for Firefox). */
  manifestDir: string
  kind: 'chromium' | 'firefox'
}

export function targets(home: string, platform: NodeJS.Platform): Target[] {
  const mac = platform === 'darwin'
  const support = join(home, 'Library', 'Application Support')
  const cfg = join(home, '.config')
  const chromium = (browser: string, linux: string, macDir: string): Target => {
    const config = mac ? join(support, macDir) : join(cfg, linux)
    return { browser, config, manifestDir: join(config, 'NativeMessagingHosts'), kind: 'chromium' }
  }
  const moz = mac ? join(support, 'Mozilla') : join(home, '.mozilla')
  return [
    chromium('Chrome', 'google-chrome', 'Google/Chrome'),
    chromium('Chromium', 'chromium', 'Chromium'),
    chromium('Brave', 'BraveSoftware/Brave-Browser', 'BraveSoftware/Brave-Browser'),
    chromium('Edge', 'microsoft-edge', 'Microsoft Edge'),
    {
      browser: 'Firefox',
      config: moz,
      manifestDir: join(moz, mac ? 'NativeMessagingHosts' : 'native-messaging-hosts'),
      kind: 'firefox'
    }
  ]
}

export function manifestFor(kind: Target['kind'], hostPath: string): object {
  const base = {
    name: HOST_NAME,
    description: 'OpenRobin: the link between the browser extension and the app',
    path: hostPath,
    type: 'stdio'
  }
  return kind === 'chromium'
    ? { ...base, allowed_origins: [`chrome-extension://${CHROME_EXTENSION_ID}/`] }
    : { ...base, allowed_extensions: [FIREFOX_EXTENSION_ID] }
}

const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

export interface InstallResult {
  /** The browsers that got a manifest. */
  browsers: string[]
  hostPath: string
}

/**
 * `dataDir` holds the host program and its start script. `home` is the user home (a test passes
 * another one). `exec` is the program that runs the host: Electron in the node mode.
 */
export async function installHost(opts: {
  dataDir: string
  socket: string
  exec: string
  home?: string
  platform?: NodeJS.Platform
}): Promise<InstallResult> {
  const dir = join(opts.dataDir, 'browser')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const hostJs = join(dir, 'host.mjs')
  const hostPath = join(dir, 'openrobin-host')
  await writeFile(hostJs, hostSource)
  // The start script holds no secret. The socket is a file that only the user can open.
  await writeFile(
    hostPath,
    `#!/bin/sh\nOPENROBIN_BROWSER_SOCKET=${q(opts.socket)} ELECTRON_RUN_AS_NODE=1 exec ${q(opts.exec)} ${q(hostJs)}\n`
  )
  await chmod(hostPath, 0o755)
  const browsers: string[] = []
  for (const t of targets(opts.home ?? homedir(), opts.platform ?? process.platform)) {
    if (!existsSync(t.config)) continue
    await mkdir(t.manifestDir, { recursive: true })
    await writeFile(
      join(t.manifestDir, `${HOST_NAME}.json`),
      JSON.stringify(manifestFor(t.kind, hostPath), null, 2)
    )
    browsers.push(t.browser)
  }
  return { browsers, hostPath }
}

export const hostDirOf = (hostPath: string): string => dirname(hostPath)
