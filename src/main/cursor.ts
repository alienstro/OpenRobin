import { screen } from 'electron'
import dbus from 'dbus-next'
import { createServer, type Server } from 'node:http'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { log } from './log'
import { getBus, type DBusIface } from './dbus-types'

const SCRIPT_NAME = 'openrobin-kwin'

export interface CursorPoint {
  /** global compositor logical coords */
  x: number
  y: number
}

export interface CursorSource {
  stop(): Promise<void>
}

/** Tiny loopback server the KWin script reports to (KWin 6 QML scripts have no callDBus). */
function listen(cb: (p: CursorPoint) => void): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1')
      const x = Number(u.searchParams.get('x'))
      const y = Number(u.searchParams.get('y'))
      if (u.pathname === '/cursor' && Number.isFinite(x) && Number.isFinite(y)) cb({ x, y })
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

/** Convert global compositor coords to overlay-local coords for the primary display. */
export function toOverlayLocal(p: CursorPoint): CursorPoint {
  const b = screen.getPrimaryDisplay().bounds
  return { x: p.x - b.x, y: p.y - b.y }
}

/** Fallback when the pointer is unknowable: park in the bottom-right corner. */
export function fixedCorner(): CursorPoint {
  const b = screen.getPrimaryDisplay().bounds
  return { x: b.width - 260, y: b.height - 120 }
}
