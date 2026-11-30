/**
 * The question panel: a small window next to the robin with a text box (typed question) or
 * clickable follow-up pills. It is its own window, because the overlay is click-through and
 * cannot take the keyboard focus. KWin places it on Wayland (see cursor.ts).
 */
import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { IPC, type PanelInit } from '../shared/ipc'
import { displayAt, placePanel } from '../shared/pointing'
import { fixedCorner, getLastPointer, setPanelPlacement } from './cursor'
import { log } from './log'

const WIDTH = 400
const ASK_HEIGHT = 64
const PILL_HEIGHT = 40
const PILLS_PAD = 12
/** A panel that nobody uses goes away after this time. */
const LIFETIME_MS = 60_000

let win: BrowserWindow | null = null
let timer: NodeJS.Timeout | undefined
let onAsk: (text: string) => void = () => undefined

export function initPanel(deps: { onAsk: (text: string) => void }): void {
  onAsk = deps.onAsk
  const trusted = (e: Electron.IpcMainEvent): boolean => !!win && e.sender === win.webContents
  ipcMain.on(IPC.panelAsk, (e, text: unknown) => {
    if (!trusted(e) || typeof text !== 'string' || !text.trim()) return
    closePanel()
    onAsk(text.trim().slice(0, 500))
  })
  ipcMain.on(IPC.panelClose, (e) => trusted(e) && closePanel())
}

export function closePanel(): void {
  clearTimeout(timer)
  setPanelPlacement(null)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

/** The panel window, for the screenshot dev tool. */
export const getPanelWindow = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

function open(init: PanelInit, height: number): void {
  closePanel()
  const ask = init.mode === 'ask'
  const pointer = getLastPointer() ?? fixedCorner()
  const displays = screen.getAllDisplays().map((d) => ({ bounds: d.bounds }))
  const bounds = (displayAt(displays, pointer) ?? displays[0])?.bounds
  if (!bounds) return
  const at = placePanel(pointer, { width: WIDTH, height }, bounds)
  const caption = ask ? 'openrobin panel ask' : 'openrobin panel pills'
  const w = new BrowserWindow({
    x: at.x,
    y: at.y,
    width: WIDTH,
    height,
    title: caption,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Only the text box needs the keyboard. The pills must not steal the focus.
    focusable: ask,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win = w
  w.on('page-title-updated', (e) => e.preventDefault())
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.once('did-finish-load', () => w.webContents.send(IPC.panelInit, init))
  w.once('ready-to-show', () => {
    if (ask) {
      w.show()
      w.focus()
    } else w.showInactive()
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    void w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/panel.html`)
  } else {
    void w.loadFile(join(import.meta.dirname, '../renderer/panel.html'))
  }
  // Wayland ignores the position above, so KWin moves the window (and focuses the text box).
  setPanelPlacement({
    caption,
    x: at.x,
    y: at.y,
    width: WIDTH,
    height,
    activate: ask
  })
  timer = setTimeout(closePanel, LIFETIME_MS)
  log('panel', 'open', init.mode, at)
}

/** Show the text box for a typed question. */
export function openAskBox(): void {
  open({ mode: 'ask', suggestions: [] }, ASK_HEIGHT)
}

/** Show follow-up questions as pills. A click on a pill asks it. */
export function showPills(suggestions: string[]): void {
  if (suggestions.length === 0) return
  open({ mode: 'pills', suggestions }, PILLS_PAD + suggestions.length * PILL_HEIGHT)
}
