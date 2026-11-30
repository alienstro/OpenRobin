import { app, screen } from 'electron'
import { join } from 'node:path'
import { createOverlay, overlayBounds, sendBuddyMove, sendPtt, sendStatus } from './overlay'
import { initLoop, pttDown, pttUp } from './loop'
import { loadSettings } from './settings-store'
import { initKeystore, keyStatus } from './keystore'
import {
  openSettings,
  pushOverlayConfig,
  registerSettingsIpc,
  setHotkeyInfo
} from './settings-window'
import { createTray, setTrayStatus } from './tray'
import { fixedCorner, startKwinCursor, toOverlayLocal } from './cursor'
import { startGlobalShortcutHotkey, startPortalHotkey, type PttSource } from './hotkey'
import { log } from './log'
import { runSelfShot } from './selfshot'
import type { BuddyMove } from '../shared/ipc'

// productName is 'OpenRobin' but the data dir stays lowercase (stable path, matches phase 1).
app.setPath('userData', join(app.getPath('appData'), 'openrobin'))

if (!app.requestSingleInstanceLock()) app.quit()

const status: Record<string, string> = {}
const setStatus = (k: string, v: string): void => {
  status[k] = v
  sendStatus(status)
}

const isWayland = process.env['XDG_SESSION_TYPE'] === 'wayland'
/** Debug switch used to document what works without the KWin helper script. */
const noKwin = process.env['OPENROBIN_NO_KWIN'] === '1'

function onPtt(down: boolean, source: PttSource): void {
  log('ptt', down ? 'DOWN' : 'UP', source)
  sendPtt({ down, source })
  setStatus('ptt', `${down ? 'DOWN' : 'up'} (${source})`)
  if (down) pttDown()
  else void pttUp()
}

async function setupHotkey(): Promise<void> {
  const handlers = {
    onDown: (s: PttSource) => onPtt(true, s),
    onUp: (s: PttSource) => onPtt(false, s)
  }
  if (isWayland) {
    try {
      await startPortalHotkey(handlers)
      setStatus('hotkey', 'portal GlobalShortcuts bound')
      setHotkeyInfo('Active (xdg-desktop-portal GlobalShortcuts)')
      return
    } catch (e) {
      log('hotkey', 'portal failed:', (e as Error).message)
      setStatus('hotkey', `portal FAILED: ${(e as Error).message}`)
      setHotkeyInfo(`Portal failed: ${(e as Error).message}`)
    }
  }
  const ok = startGlobalShortcutHotkey(handlers)
  setStatus('hotkey', ok ? 'globalShortcut (down only, emulated up)' : 'NO HOTKEY')
  setHotkeyInfo(ok ? 'Active (Electron globalShortcut)' : 'No hotkey could be registered')
}

/** Dev/test only: SIGUSR2 = key down, SIGHUP = key up (lets scripts drive the loop without a keyboard). */
function setupDebugSignals(): void {
  if (process.env['OPENROBIN_DEBUG_SIGNALS'] !== '1') return
  process.on('SIGUSR2', () => onPtt(true, 'globalShortcut'))
  process.on('SIGHUP', () => onPtt(false, 'globalShortcut'))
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

app.on('second-instance', () => openSettings())

app.whenReady().then(async () => {
  await loadSettings()
  await initKeystore()
  registerSettingsIpc()
  initLoop({ openSettings, setStatus, onActivity: setTrayStatus })
  createTray()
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
    pushOverlayConfig()
    void setupCursor()
    setupDebugSignals()
    void setupHotkey().then(pushOverlayConfig)
    // First run (or dev switch): show settings so the user can paste a key.
    if (keyStatus().source === 'none' || process.env['OPENROBIN_OPEN_SETTINGS'] === '1') {
      openSettings()
    }
  })
})

// The overlay stays open for the app's lifetime; closing settings must not quit.
app.on('window-all-closed', () => undefined)
