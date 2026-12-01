/** The browser link of the app: the socket server, the pairing book and the install step. */
import { app } from 'electron'
import { chmod, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { log } from '../log'
import { installHost, type InstallResult } from './install'
import { BrowserLink } from './link'
import { PairingBook, readPaired, writeAtomic } from './pairing'
import { BrowserServer, socketPath } from './server'

let book: PairingBook | null = null
let server: BrowserServer | null = null
let link: BrowserLink | null = null

const pairFile = (): string => join(app.getPath('userData'), 'browser-pairing.json')

/** Start the socket server. A failure is logged: the rest of the app works without the browser. */
export async function initBrowser(): Promise<void> {
  const saved = await readPaired(pairFile())
  book = new PairingBook(saved, (list) => {
    writeAtomic(pairFile(), JSON.stringify(list)).catch((e: Error) =>
      log('browser', 'the pairing file was not saved:', e.message)
    )
  })
  const path = socketPath(app.getPath('userData'))
  server = new BrowserServer(path, book)
  link = new BrowserLink(server)
  try {
    // The folder of the socket belongs to the user only (review S2). A runtime folder is already so.
    if (dirname(path) === app.getPath('userData')) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      await chmod(dirname(path), 0o700)
    }
    await server.start()
  } catch (e) {
    log('browser', 'the socket server did not start:', (e as Error).message)
  }
}

export const shutdownBrowser = (): void => server?.stop()
export const getBrowserLink = (): BrowserLink | null => link

export interface BrowserStatus {
  paired: { browser: string; at: number }[]
  connected: number
}

export const browserStatus = (): BrowserStatus => ({
  paired: book?.list() ?? [],
  connected: server?.connectedCount() ?? 0
})

export function startPairing(): { code: string; expires: number } {
  if (!book) throw new Error('The browser link is not ready.')
  return book.startPairing(Date.now())
}

export function unpairAll(): void {
  book?.clear()
  server?.disconnectAll()
}

export function installBrowserHost(): Promise<InstallResult> {
  return installHost({
    dataDir: app.getPath('userData'),
    socket: socketPath(app.getPath('userData')),
    exec: process.execPath,
    // A test switch, like OPENROBIN_DATA_DIR: write the manifests in another home folder.
    ...(!app.isPackaged && process.env['OPENROBIN_NM_HOME']
      ? { home: process.env['OPENROBIN_NM_HOME'] }
      : {})
  })
}
