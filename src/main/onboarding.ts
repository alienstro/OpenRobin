/**
 * The first-run tour: key, microphone, screen capture, shortcuts, morning suggestions and a short demo. It opens on
 * the first start, and the tray reopens it. The user can skip it at any step.
 */
import { BrowserWindow, app, ipcMain, nativeImage, screen, systemPreferences } from 'electron'
import { join } from 'node:path'
import {
  IPC,
  type KeyTestResult,
  type MacPane,
  type MacPermissions,
  type MicAccess,
  type OnboardingSnapshot,
  type PortalShortcutInfo
} from '../shared/ipc'
import { TYPED_TRIGGERS } from '../shared/settings'
import { draggableApp, startAppDrag } from './app-drag'
import { captureForModel } from './capture'
import { getLastPointer } from './cursor'
import { configurePortalShortcuts, listPortalShortcuts } from './hotkey'
import { keyStatus } from './keystore'
import { hasAccessibility, openPane, permissions } from './mac-permissions'
import { applyTypedTrigger, typedStatus } from './key-trigger'
import { askText } from './loop'
import { log } from './log'
import { t, tn } from '../shared/i18n'
import { allowMicFor } from './overlay'
import { getSettings, saveSettings } from './settings-store'
import {
  getHotkeyLabel,
  getHotkeyStatus,
  getHotkeyToggle,
  pushOverlayConfig,
  trustWindow
} from './settings-window'

/** The question of the demo: a short answer, about 10 seconds of speech, and a marker. */
export const demoQuestion = (): string => t('onboarding.demoQuestion')

let win: BrowserWindow | null = null
let demoRunning = false
/** The tour shows the shortcut step. Only then the push-to-talk key is for the tour. */
let onShortcutStep = false

const PANES: MacPane[] = ['screen', 'accessibility', 'microphone', 'inputMonitoring']

/** Index of the shortcut step in the page (see onboarding.ts of the renderer). */
const SHORTCUT_STEP = 3

const alive = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

const appToDrag = (): string | null =>
  draggableApp({ platform: process.platform, packaged: app.isPackaged, execPath: process.execPath })

// The package holds resources/, not build/. So the tray picture is the drag icon.
const dragIcon = (): Electron.NativeImage =>
  nativeImage.createFromPath(join(import.meta.dirname, '../../resources/tray.png'))

/** True while the tour shows the shortcut step. Push-to-talk then only reports to the tour. */
export const isOnboardingOpen = (): boolean => alive() !== null && onShortcutStep && !demoRunning

/** Tell the tour that the push-to-talk key went down or up. */
export function notifyPtt(down: boolean): void {
  alive()?.webContents.send(IPC.onboardPtt, down)
}

const trusted = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean => {
  const w = alive()
  return !!w && e.sender === w.webContents
}

function handle<A, R>(channel: string, fn: (arg: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (e, arg: A) => {
    if (!trusted(e)) throw new Error('forbidden')
    return fn(arg)
  })
}

async function finish(skipped: boolean): Promise<void> {
  log('onboarding', skipped ? 'skipped' : 'finished')
  await saveSettings({ ...getSettings(), onboardingDone: true })
  alive()?.close()
}

export function registerOnboardingIpc(): void {
  trustWindow(alive)
  allowMicFor(() => alive()?.webContents ?? null)
  handle(IPC.onboardGet, (): OnboardingSnapshot => {
    const k = keyStatus()
    return {
      key: { source: k.source, backend: k.backend, canStore: k.canStore },
      platform: process.platform,
      wayland: process.env['XDG_SESSION_TYPE'] === 'wayland',
      appDrag: appToDrag() !== null,
      hotkeyLabel: getHotkeyLabel(),
      hotkeyToggle: getHotkeyToggle(),
      hotkeyStatus: getHotkeyStatus(),
      typedTrigger: getSettings().typedTrigger,
      typedStatus: typedStatus(),
      morningEnabled: getSettings().morningEnabled
    }
  })
  handle(IPC.onboardMic, async (): Promise<MicAccess> => {
    // Only macOS has a system prompt. On Linux the page opens the mic and shows the level.
    if (process.platform !== 'darwin') return 'granted'
    const status = systemPreferences.getMediaAccessStatus('microphone')
    if (status === 'granted') return 'granted'
    if (status === 'not-determined') {
      return (await systemPreferences.askForMediaAccess('microphone')) ? 'granted' : 'denied'
    }
    return status === 'denied' || status === 'restricted' ? 'denied' : 'unknown'
  })
  handle(IPC.onboardCapture, async (): Promise<KeyTestResult> => {
    try {
      // The shot is for a size check only. It is never saved or sent.
      const shots = await captureForModel(
        join(app.getPath('userData'), 'captures'),
        getLastPointer()
      )
      const sizes = shots.screens.map((s) => `${s.sent.width}x${s.sent.height}`).join(', ')
      return {
        ok: true,
        message: t('onboarding.captured', {
          screens: tn('onboarding.screens', shots.screens.length),
          sizes,
          ms: shots.ms
        })
      }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  })
  handle(IPC.onboardPerms, (): MacPermissions => permissions())
  handle(IPC.onboardPane, (pane: unknown): Promise<void> => {
    const known = PANES.find((p) => p === pane)
    if (!known) throw new Error('bad pane')
    return openPane(known)
  })
  // The page sends no path: the main process drags only its own app file.
  handle(IPC.onboardDragApp, (): boolean => {
    const w = alive()
    return !!w && startAppDrag(appToDrag(), dragIcon, (item) => w.webContents.startDrag(item))
  })
  handle(IPC.onboardAccessPrompt, (): boolean => hasAccessibility(true))
  handle(IPC.onboardShortcuts, async (): Promise<PortalShortcutInfo[]> => {
    try {
      return await listPortalShortcuts()
    } catch (e) {
      log('onboarding', 'could not list shortcuts:', (e as Error).message)
      return []
    }
  })
  handle(IPC.onboardConfigure, () => configurePortalShortcuts())
  handle(IPC.onboardTyped, async (t: unknown): Promise<string> => {
    const trigger = TYPED_TRIGGERS.find((x) => x === t)
    if (!trigger) throw new Error('bad trigger')
    await saveSettings({ ...getSettings(), typedTrigger: trigger })
    return (await applyTypedTrigger()).status
  })
  handle(IPC.onboardMorning, async (on: unknown): Promise<boolean> => {
    if (typeof on !== 'boolean') throw new Error('bad value')
    await saveSettings({ ...getSettings(), morningEnabled: on })
    return getSettings().morningEnabled
  })
  ipcMain.on(IPC.onboardStep, (e, n: unknown) => {
    if (trusted(e)) onShortcutStep = n === SHORTCUT_STEP
  })
  handle(IPC.onboardDemo, async (): Promise<boolean> => {
    const w = alive()
    if (!w || demoRunning) return false
    demoRunning = true
    // The tour must not be in the screenshot, or the answer would describe the tour.
    w.hide()
    try {
      return await askText(demoQuestion(), false)
    } finally {
      demoRunning = false
      if (alive()) {
        w.show()
        w.focus()
      }
    }
  })
  ipcMain.on(IPC.onboardFinish, (e, skipped: unknown) => {
    if (trusted(e)) void finish(skipped === true)
  })
}

export function openOnboarding(): BrowserWindow {
  const open = alive()
  if (open) {
    open.show()
    open.focus()
    return open
  }
  const bounds = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    width: 640,
    height: Math.min(760, Math.max(560, bounds.height - 80)),
    minWidth: 520,
    minHeight: 520,
    title: t('window.onboarding'),
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    show: false,
    // macOS: the app drag must start while System Settings is in front (ADR 0005).
    acceptFirstMouse: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  const w = win
  w.removeMenu()
  pushOverlayConfig()
  w.once('ready-to-show', () => w.show())
  // Closing the window is a skip: the tour must not come back at each start.
  w.on('close', () => {
    if (!getSettings().onboardingDone)
      void saveSettings({ ...getSettings(), onboardingDone: true }).then(pushOverlayConfig)
  })
  w.on('closed', () => {
    if (win === w) win = null
    pushOverlayConfig()
    onShortcutStep = false
  })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env['ELECTRON_RENDERER_URL']) {
    void w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/onboarding.html`)
  } else {
    void w.loadFile(join(import.meta.dirname, '../renderer/onboarding.html'))
  }
  return w
}

export const getOnboardingWindow = (): BrowserWindow | null => alive()
