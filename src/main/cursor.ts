import { screen } from 'electron'
import dbus from 'dbus-next'
import { createServer, type Server } from 'node:http'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { log } from './log'
import { getBus, type DBusIface } from './dbus-types'
import { displayAt } from '../shared/pointing'
import type { BuddyMove } from '../shared/ipc'

const SCRIPT_NAME = 'openrobin-kwin'

export interface CursorPoint {
  /** global compositor logical coords */
  x: number
  y: number
}

export interface CursorSource {
  stop(): Promise<void>
}

/** Where the KWin script must put the question panel (Wayland clients cannot place themselves). */
export interface PanelPlacement {
  caption: string
  /** Global logical px. */
  x: number
  y: number
  width: number
  height: number
  /** Give the panel the keyboard focus. */
  activate: boolean
}

let placement: PanelPlacement | null = null
/** Ask the KWin script to place a panel window. Pass null to cancel. */
export const setPanelPlacement = (p: PanelPlacement | null): void => {
  placement = p
}

/** Tiny loopback server the KWin script reports to (KWin 6 QML scripts have no callDBus). */
function listen(cb: (p: CursorPoint) => void): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1')
      const x = Number(u.searchParams.get('x'))
      const y = Number(u.searchParams.get('y'))
      if (u.pathname === '/cursor' && Number.isFinite(x) && Number.isFinite(y)) cb({ x, y })
      if (u.pathname === '/place' && placement) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(placement))
        return
      }
      if (u.pathname === '/placed') placement = null
      res.writeHead(204).end()
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 })
    })
  })
}

/**
 * Wayland: apps cannot read the pointer. A KWin script (which runs inside the compositor)
 * can, and pushes positions to us. It also pins the overlay on top (Wayland clients can't).
 * Returns null if KWin scripting is unavailable (non-KDE compositor).
 */
export async function startKwinCursor(
  cb: (p: CursorPoint) => void,
  srcDir: string,
  workDir: string
): Promise<CursorSource | null> {
  let server: Server | undefined
  try {
    const bus = getBus()
    const listening = await listen(cb)
    server = listening.server

    // Install a copy of the script with our port baked in.
    // Unique dir per run: KWin caches compiled QML by URL, so reusing a path runs stale code.
    const dest = join(workDir, 'kwin', `${SCRIPT_NAME}-${listening.port}`)
    await rm(join(workDir, 'kwin'), { recursive: true, force: true })
    await mkdir(dest, { recursive: true })
    await cp(srcDir, dest, { recursive: true })
    const qmlPath = join(dest, 'contents/ui/main.qml')
    await writeFile(
      qmlPath,
      (await readFile(qmlPath, 'utf8')).replaceAll('__PORT__', String(listening.port))
    )

    const kwin = await bus.getProxyObject('org.kde.KWin', '/Scripting')
    const scripting = kwin.getInterface('org.kde.kwin.Scripting') as unknown as DBusIface
    // Unload a stale copy from a previous crashed run, then load fresh.
    await scripting.unloadScript(SCRIPT_NAME).catch(() => undefined)
    // loadDeclarativeScript is overloaded ('s' and 'ss'); dbus-next can't pick, so send explicitly.
    const reply = await bus.call(
      new dbus.Message({
        destination: 'org.kde.KWin',
        path: '/Scripting',
        interface: 'org.kde.kwin.Scripting',
        member: 'loadDeclarativeScript',
        signature: 'ss',
        body: [qmlPath, SCRIPT_NAME]
      })
    )
    const id = reply?.body[0] as number
    if (typeof id !== 'number' || id < 0) throw new Error(`loadDeclarativeScript returned ${id}`)
    const scriptObj = await bus.getProxyObject('org.kde.KWin', `/Scripting/Script${id}`)
    await (scriptObj.getInterface('org.kde.kwin.Script') as unknown as DBusIface).run()
    log('cursor', 'kwin script running', id, 'port', listening.port)
    return {
      stop: async () => {
        await scripting.unloadScript(SCRIPT_NAME).catch(() => undefined)
        server?.close()
      }
    }
  } catch (e) {
    server?.close()
    log('cursor', 'kwin script unavailable:', (e as Error).message)
    return null
  }
}

let lastPointer: CursorPoint | null = null
let lastSource: BuddyMove['source'] | null = null

/** Where the last pointer position came from. The agent needs a real feed, not a fixed corner. */
export const getPointerSource = (): BuddyMove['source'] | null => lastSource
/** Set at start, because the KWin script reports only when the pointer moves. */
export const setPointerSource = (s: BuddyMove['source']): void => {
  lastSource = s
}

/** The last pointer position in global logical px, or null before the first report. */
export const getLastPointer = (): CursorPoint | null => lastPointer

/** Convert a global pointer position to a move of the robin on the display that holds it. */
export function toBuddyMove(p: CursorPoint, source: BuddyMove['source']): BuddyMove | null {
  lastPointer = p
  lastSource = source
  const d = displayAt(
    screen.getAllDisplays().map((x) => ({ bounds: x.bounds, id: x.id })),
    p
  )
  return d ? { displayId: d.id, x: p.x - d.bounds.x, y: p.y - d.bounds.y, source } : null
}

/** Fallback when the pointer is unknowable: park in the bottom-right corner (global px). */
export function fixedCorner(): CursorPoint {
  const b = screen.getPrimaryDisplay().bounds
  return { x: b.x + b.width - 260, y: b.y + b.height - 120 }
}
