import { BrowserWindow, ipcMain, screen, session } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import type {
  BubbleMessage,
  BuddyMove,
  BuddyState,
  MicCommand,
  MicResult,
  OverlayConfig,
  PointMessage,
  PttState
} from '../shared/ipc'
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

  // The overlay records the microphone (getUserMedia); allow only that, only for this window.
  const allow = (wc: Electron.WebContents | null, permission: string): boolean =>
    permission === 'media' && wc === win?.webContents
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) =>
    cb(allow(wc, permission))
  )
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allow(wc, permission))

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

const send = (channel: string, payload?: unknown): void => win?.webContents.send(channel, payload)

export const sendBuddyState = (s: BuddyState): void => send(IPC.buddyState, s)
export const sendBubble = (b: BubbleMessage | null): void => send(IPC.bubble, b)
export const sendPoint = (p: PointMessage | null): void => send(IPC.point, p)
export const sendConfig = (c: OverlayConfig): void => send(IPC.overlayConfig, c)
export const sendMic = (c: MicCommand): void => send(IPC.mic, c)
export const sendPlay = (mp3: Uint8Array): void => send(IPC.play, mp3)
export const sendStopAudio = (): void => send(IPC.stopAudio)

/** Wait for the next overlay -> main message on `channel` (or reject after `ms`). */
function once<T>(channel: string, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ipcMain.removeListener(channel, onMsg)
      reject(new Error(`no reply on ${channel}`))
    }, ms)
    const onMsg = (e: Electron.IpcMainEvent, v: T): void => {
      if (e.sender !== win?.webContents) return
      clearTimeout(timer)
      ipcMain.removeListener(channel, onMsg)
      resolve(v)
    }
    ipcMain.on(channel, onMsg)
  })
}

/** Ask the overlay to stop recording and hand back the WAV. */
export function stopMic(): Promise<MicResult> {
  const result = once<MicResult>(IPC.micResult, 8000)
  sendMic({ cmd: 'stop' })
  return result.catch(() => ({ ok: false as const, error: 'The microphone did not respond.' }))
}

/** Play mp3 bytes in the overlay; resolves when it ends (error string if it failed). */
export function playAudio(mp3: Uint8Array, signal: AbortSignal): Promise<string | undefined> {
  return new Promise((resolve) => {
    const done = once<string | undefined>(IPC.playEnded, 120_000).catch(() => 'playback timed out')
    const onAbort = (): void => {
      sendStopAudio()
      resolve(undefined)
    }
    if (signal.aborted) return resolve(undefined)
    signal.addEventListener('abort', onAbort, { once: true })
    sendPlay(mp3)
    void done.then((err) => {
      signal.removeEventListener('abort', onAbort)
      resolve(err)
    })
  })
}
