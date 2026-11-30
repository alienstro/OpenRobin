import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import type { BuddyMove, PttState } from '../shared/ipc'
import { log } from './log'

let win: BrowserWindow | null = null

/**
 * Create the transparent, always-on-top, click-through overlay covering the primary display.
 * The overlay is local to the display: buddy coords are display-relative CSS px.
 */
export function createOverlay(): BrowserWindow {
  const display = screen.getPrimaryDisplay()
  const { x, y, width, height } = display.bounds

  win = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.setIgnoreMouseEvents(true, { forward: true })
  // 'screen-saver' is the highest level on macOS/X11; Wayland ignores most of this (see docs).
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  win.once('ready-to-show', () => win?.showInactive())

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }
  log('overlay', 'created', { x, y, width, height, scale: display.scaleFactor })
  return win
}

export function overlayBounds(): Electron.Rectangle {
  return screen.getPrimaryDisplay().bounds
}

export function sendBuddyMove(m: BuddyMove): void {
  win?.webContents.send(IPC.buddyMove, m)
}

export function sendPtt(s: PttState): void {
  win?.webContents.send(IPC.pttState, s)
}

export function sendStatus(lines: Record<string, string>): void {
  win?.webContents.send(IPC.status, lines)
}

export function getOverlay(): BrowserWindow | null {
  return win
}
