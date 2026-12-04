import { BrowserWindow, ipcMain, screen, session, type Display } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/ipc'
import type {
  AnnotationItem,
  AnnotationMove,
  BubbleMessage,
  BuddyMove,
  BuddyState,
  ClipEvent,
  ClipMessage,
  ControlState,
  MicCommand,
  MicResult,
  OverlayConfig,
  PointMessage,
  PttState
} from '../shared/ipc'
import { log } from './log'
import { t } from '../shared/i18n'

interface Overlay {
  win: BrowserWindow
  display: Display
  /** The primary overlay also records the microphone and plays the voice. */
  primary: boolean
}

const overlays = new Map<number, Overlay>()
/** Other windows that may use the microphone (the first-run tour checks the level). */
let extraMicWindow: () => Electron.WebContents | null = () => null

export function allowMicFor(getter: () => Electron.WebContents | null): void {
  extraMicWindow = getter
}
let onReady: (() => void) | null = null

// A destroyed window throws on each use. Use these helpers before you call a window (issue 24).
const usable = (o: Overlay): boolean => !o.win.isDestroyed() && !o.win.webContents.isDestroyed()
const live = (): Overlay[] => [...overlays.values()].filter(usable)

/** The overlay that owns the microphone and the audio. */
function primary(): Overlay | undefined {
  return live().find((o) => o.primary)
}

function createOne(display: Display, isPrimary: boolean): Overlay {
  const { x, y, width, height } = display.bounds
  const win = new BrowserWindow({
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
    // macOS: a panel (non-activating NSPanel) can sit above full-screen apps. The larger-than-
    // screen flag stops macOS from pushing the window below the menu bar. Unverified on a Mac.
    ...(process.platform === 'darwin' ? { type: 'panel', enableLargerThanScreen: true } : {}),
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
  // skipTransformProcessType keeps the app out of the Dock (macOS would show the icon).
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true
  })
  win.once('ready-to-show', () => win.showInactive())
  // A late event of a replaced window must not remove the new one (issue 24).
  win.on('closed', () => {
    if (overlays.get(display.id)?.win !== win) return
    overlays.delete(display.id)
    log('overlay', 'closed', { id: display.id })
  })

  const query = { display: String(display.id), primary: isPrimary ? '1' : '0' }
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${new URLSearchParams(query)}`)
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query })
  }
  log('overlay', 'created', { id: display.id, x, y, width, height, scale: display.scaleFactor })
  return { win, display, primary: isPrimary }
}

/** Create or remove the overlays so that each display has one. */
function reconcile(): void {
  const displays = screen.getAllDisplays()
  const primaryId = screen.getPrimaryDisplay().id
  const same =
    displays.length === overlays.size &&
    displays.every((d) => {
      const o = overlays.get(d.id)
      return o && usable(o) && o.primary === (d.id === primaryId)
    })
  if (!same) {
    const old = [...overlays.values()]
    // Clear first, so that the `closed` handler does not log a replaced window as closed (issue 24).
    overlays.clear()
    for (const o of old) if (!o.win.isDestroyed()) o.win.destroy()
    for (const d of displays) overlays.set(d.id, createOne(d, d.id === primaryId))
    primary()?.win.webContents.once('did-finish-load', () => onReady?.())
    return
  }
  for (const d of displays) {
    const o = overlays.get(d.id)
    if (o && JSON.stringify(o.display.bounds) !== JSON.stringify(d.bounds)) {
      o.display = d
      o.win.setBounds(d.bounds)
    }
  }
}

/**
 * Create one transparent, always-on-top, click-through overlay for each display. Coordinates
 * in an overlay are local to its display (CSS px). Returns the primary overlay.
 * `ready` runs each time the primary overlay has loaded (also after a display change).
 */
export function createOverlays(ready: () => void): BrowserWindow {
  onReady = ready
  // The overlay records the microphone (getUserMedia); allow only that, only for the primary.
  const allow = (wc: Electron.WebContents | null, permission: string): boolean =>
    permission === 'media' && !!wc && (wc === primary()?.win.webContents || wc === extraMicWindow())
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) =>
    cb(allow(wc, permission))
  )
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allow(wc, permission))

  reconcile()
  let timer: NodeJS.Timeout | undefined
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(reconcile, 300)
  }
  screen.on('display-added', later)
  screen.on('display-removed', later)
  screen.on('display-metrics-changed', later)
  return (primary() as Overlay).win
}

export function overlayBounds(): Electron.Rectangle {
  return screen.getPrimaryDisplay().bounds
}

/** True for the window of an overlay. These windows hold live state and the microphone: never reload one. */
export const isOverlayWindow = (w: BrowserWindow): boolean =>
  [...overlays.values()].some((o) => o.win === w)

/** The primary overlay window (dev tools use it). */
export function getOverlay(): BrowserWindow | null {
  return primary()?.win ?? null
}

const send = (channel: string, payload?: unknown): void => {
  for (const o of live()) o.win.webContents.send(channel, payload)
}
const sendPrimary = (channel: string, payload?: unknown): void =>
  primary()?.win.webContents.send(channel, payload)

export const sendBuddyMove = (m: BuddyMove): void => send(IPC.buddyMove, m)
export const sendPtt = (s: PttState): void => send(IPC.pttState, s)
export const sendStatus = (lines: Record<string, string>): void => send(IPC.status, lines)
export const sendBuddyState = (s: BuddyState): void => send(IPC.buddyState, s)
export const sendBubble = (b: BubbleMessage | null): void => send(IPC.bubble, b)
export const sendPoint = (p: PointMessage | null): void => send(IPC.point, p)
export const sendControl = (c: ControlState): void => send(IPC.control, c)
export const sendLocale = (code: string): void => send(IPC.localeChanged, code)
export const sendConfig = (c: OverlayConfig): void => send(IPC.overlayConfig, c)
export const sendMic = (c: MicCommand): void => sendPrimary(IPC.mic, c)
export const sendClip = (c: ClipMessage): void => sendPrimary(IPC.playClip, c)
export const sendStopAudio = (): void => sendPrimary(IPC.stopAudio)

/** Draw annotations. Each overlay gets only the items of its own display. */
export function sendAnnotations(items: AnnotationItem[] | null): void {
  for (const o of live()) {
    const own = items && items.filter((i) => i.displayId === o.display.id)
    o.win.webContents.send(IPC.annotate, own)
  }
}

/** Move pinned shapes. Each overlay ignores the ids that it does not draw. */
export const sendAnnotationMoves = (moves: AnnotationMove[]): void => send(IPC.annotateMove, moves)
/** Fade out shapes whose target is gone. */
export const sendAnnotationDrops = (ids: number[]): void => send(IPC.annotateDrop, ids)

/** Run `cb` for each clip event of the primary overlay. */
export function onClipEvent(cb: (e: ClipEvent) => void): void {
  ipcMain.on(IPC.clipEvent, (e, ev: ClipEvent) => {
    if (e.sender === primary()?.win.webContents) cb(ev)
  })
}

/** Ask the primary overlay to stop recording and hand back the WAV. */
export function stopMic(): Promise<MicResult> {
  const noReply = (): MicResult => ({ ok: false, error: t('mic.noResponse') })
  // With no primary overlay, no window can reply, so do not wait (issue 24).
  if (!primary()) return Promise.resolve(noReply())
  const result = new Promise<MicResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      ipcMain.removeListener(IPC.micResult, onMsg)
      reject(new Error('no reply'))
    }, 8000)
    const onMsg = (e: Electron.IpcMainEvent, v: MicResult): void => {
      if (e.sender !== primary()?.win.webContents) return
      clearTimeout(timer)
      ipcMain.removeListener(IPC.micResult, onMsg)
      resolve(v)
    }
    ipcMain.on(IPC.micResult, onMsg)
  })
  sendMic({ cmd: 'stop' })
  return result.catch(noReply)
}
