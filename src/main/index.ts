import { app, screen } from 'electron'
import { join } from 'node:path'
import { createOverlay, overlayBounds, sendBuddyMove, sendPtt, sendStatus } from './overlay'
import { fixedCorner, startKwinCursor, toOverlayLocal } from './cursor'
import { startGlobalShortcutHotkey, startPortalHotkey, type PttSource } from './hotkey'
import { captureScreen } from './capture'
import { log } from './log'
import { runSelfShot } from './selfshot'
import type { BuddyMove } from '../shared/ipc'

if (!app.requestSingleInstanceLock()) app.quit()

const status: Record<string, string> = {}
const setStatus = (k: string, v: string): void => {
  status[k] = v
  sendStatus(status)
}

const isWayland = process.env['XDG_SESSION_TYPE'] === 'wayland'
/** Debug switch used to document what works without the KWin helper script. */
const noKwin = process.env['OPENROBIN_NO_KWIN'] === '1'

async function onPtt(down: boolean, source: PttSource): Promise<void> {
  log('ptt', down ? 'DOWN' : 'UP', source)
  sendPtt({ down, source })
  setStatus('ptt', `${down ? 'DOWN' : 'up'} (${source})`)
  if (down) {
    try {
      const t0 = Date.now()
      const cap = await captureScreen(join(app.getPath('userData'), 'captures'))
      log('capture', cap, `${Date.now() - t0}ms`)
      setStatus('capture', `${cap.method} ${cap.width}x${cap.height} ${Date.now() - t0}ms`)
    } catch (e) {
      log('capture', 'failed', (e as Error).message)
      setStatus('capture', `FAILED ${(e as Error).message}`)
    }
  }
}

async function setupHotkey(): Promise<void> {
  const handlers = {
    onDown: (s: PttSource) => void onPtt(true, s),
    onUp: (s: PttSource) => void onPtt(false, s)
  }
  if (isWayland) {
    try {
      await startPortalHotkey(handlers)
      setStatus('hotkey', 'portal GlobalShortcuts bound')
      return
    } catch (e) {
      log('hotkey', 'portal failed:', (e as Error).message)
      setStatus('hotkey', `portal FAILED: ${(e as Error).message}`)
    }
  }
  const ok = startGlobalShortcutHotkey(handlers)
  setStatus('hotkey', ok ? 'globalShortcut (down only, emulated up)' : 'NO HOTKEY')
}

async function setupCursor(): Promise<void> {
  const place = (p: { x: number; y: number }, source: BuddyMove['source']): void =>
    sendBuddyMove({ ...toOverlayLocal(p), source })

  if (isWayland) {
    // Wayland never tells apps where the pointer is: ask KWin, else park in a corner.
    const k = noKwin
      ? null
      : await startKwinCursor(
          (p) => place(p, 'kwin'),
          join(app.getAppPath(), 'kwin/openrobin-kwin'),
          app.getPath('userData')
        )
    if (k) {
      setStatus('cursor', 'kwin script')
      app.on('before-quit', () => void k.stop())
    } else {
      setStatus('cursor', 'fixed corner (no kwin script)')
      place(fixedCorner(), 'fixed-corner')
    }
    return
  }
  // X11 / macOS: Electron can read the pointer directly. Poll it.
  setStatus('cursor', 'electron screen.getCursorScreenPoint')
  setInterval(() => place(screen.getCursorScreenPoint(), 'electron'), 16)
}

app.whenReady().then(async () => {
  log('app', 'ready', {
    ozone: app.commandLine.getSwitchValue('ozone-platform') || '(default)',
    session: process.env['XDG_SESSION_TYPE'],
    bounds: overlayBounds()
  })
  const win = createOverlay()
  setStatus('session', `${process.env['XDG_SESSION_TYPE']} / ${process.env['XDG_CURRENT_DESKTOP']}`)
  win.webContents.once('did-finish-load', () => {
    const shot = process.env['OPENROBIN_SELFSHOT']
    if (shot) {
      void runSelfShot(shot)
      return
    }
    void setupCursor()
    void setupHotkey()
  })
})

app.on('window-all-closed', () => app.quit())
