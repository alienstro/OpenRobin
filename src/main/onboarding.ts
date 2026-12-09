/**
 * The first-run tour: key, microphone, screen capture, shortcuts, morning suggestions and a short demo. It opens on
 * the first start, and the tray reopens it. The user can skip it at any step.
 */
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  nativeImage,
  screen,
  systemPreferences
} from 'electron'
import { join } from 'node:path'
import {
  IPC,
  type DemoResult,
  type KeyTestResult,
  type MacPane,
  type MacPermissions,
  type MicAccess,
  type OnboardingSnapshot,
  type PortalShortcutInfo
} from '../shared/ipc'
import { SCREEN_STEP, SHORTCUT_STEP, restartNeeded, startStep } from '../shared/onboarding'
import { TYPED_TRIGGERS } from '../shared/settings'
import { draggableApp, startAppDrag } from './app-drag'
import { captureForModel } from './capture'
import { getLastPointer } from './cursor'
import { configurePortalShortcuts, listPortalShortcuts } from './hotkey'
import { keyStatus } from './keystore'
import { hasAccessibility, openPane, permissions, screenStatus } from './mac-permissions'
import { applyTypedTrigger, typedStatus } from './key-trigger'
import { askText } from './loop'
import { log } from './log'
import { t, tn } from '../shared/i18n'
import { allowMicFor } from './overlay'
import { getSettings, saveSettings } from './settings-store'
import { getHotkeyLabel, getHotkeyStatus, getHotkeyToggle, trustWindow } from './settings-window'

/** The question of the demo: a short answer, about 10 seconds of speech, and a marker. */
export const demoQuestion = (): string => t('onboarding.demoQuestion')

let win: BrowserWindow | null = null
let demoRunning = false
/** The tour shows the shortcut step. Only then the push-to-talk key is for the tour. */
let onShortcutStep = false

/** The furthest step that the tour showed. */
let reached = 0
/** macOS: the Screen Recording state when this process started. A change needs a restart. */
let screenAtStart = 'granted'
/** The app quits. Then a close of the tour is no skip (ADR 0012). */
let quitting = false
/** A second finish (Escape key repeat, double click) must not show a second notice or relaunch. */
let finishing = false
/** The last save of `onboardingResume`. */
let resumeSave: Promise<unknown> = Promise.resolve()

const PANES: MacPane[] = ['screen', 'accessibility', 'microphone', 'inputMonitoring']

/** The tour ends with a restart, so that Screen Recording works (ADR 0012). */
const restart = (): boolean => restartNeeded(process.platform, screenAtStart)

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

/** Save the end of the tour, then ask for the one macOS restart that the tour needs (ADR 0012). */
async function finish(skipped: boolean): Promise<void> {
  if (finishing) return
  finishing = true
  try {
    log('onboarding', skipped ? 'skipped' : 'finished')
    // A step save that is still open must not write `onboardingDone: false` after this save.
    await resumeSave
    await saveSettings({ ...getSettings(), onboardingDone: true, onboardingResume: 0 })
    alive()?.close()
    if (!restart() || (skipped && reached < SCREEN_STEP)) return
    if (skipped) {
      const r = await dialog.showMessageBox({
        type: 'info',
        message: t('onboarding.restartTitle'),
        detail: t('onboarding.restartDetail'),
        buttons: [t('update.restartNow'), t('update.later')],
        defaultId: 0,
        cancelId: 1
      })
      if (r.response !== 0) return
    }
    app.relaunch()
    app.quit()
  } finally {
    finishing = false
  }
}

export function registerOnboardingIpc(): void {
  trustWindow(alive)
  allowMicFor(() => alive()?.webContents ?? null)
  screenAtStart = screenStatus()
  app.on('before-quit', () => {
    quitting = true
  })
  handle(IPC.onboardGet, (): OnboardingSnapshot => {
    const k = keyStatus()
    const s = getSettings()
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
      morningEnabled: getSettings().morningEnabled,
      restartAtEnd: restart(),
      startStep: startStep(s.onboardingResume, s.onboardingDone, screenStatus())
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
    // Before the restart, macOS refuses the shot. The tour asks for the restart only at the end.
    const waiting = restart()
    try {
      // The shot is for a size check only. It is never saved or sent.
      const shots = await captureForModel(
        join(app.getPath('userData'), 'captures'),
        getLastPointer(),
        !waiting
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
      return {
        ok: false,
        message: waiting ? t('onboarding.screenAfterRestart') : (e as Error).message
      }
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
    return applyTypedTrigger()
  })
  handle(IPC.onboardMorning, async (on: unknown): Promise<boolean> => {
    if (typeof on !== 'boolean') throw new Error('bad value')
    await saveSettings({ ...getSettings(), morningEnabled: on })
    return getSettings().morningEnabled
  })
  ipcMain.on(IPC.onboardStep, (e, n: unknown) => {
    if (!trusted(e) || typeof n !== 'number') return
    onShortcutStep = n === SHORTCUT_STEP
    reached = Math.max(reached, n)
    // macOS can quit the app for Screen Recording. The next start opens the tour at this step.
    if (restart() && !finishing && getSettings().onboardingResume !== n) {
      resumeSave = saveSettings({ ...getSettings(), onboardingResume: n }).catch((err: Error) =>
        log('onboarding', 'resume save failed:', err.message)
      )
    }
  })
  handle(IPC.onboardDemo, async (): Promise<DemoResult> => {
    const w = alive()
    if (!w || demoRunning) return 'failed'
    // No screenshot before the restart: show no system dialog and no error (ADR 0012).
    // macOS can report 'granted' before the restart, but the shot still fails until then.
    if (restart()) return 'restart'
    demoRunning = true
    // The tour must not be in the screenshot, or the answer would describe the tour.
    w.hide()
    try {
      return (await askText(demoQuestion())) ? 'ok' : 'failed'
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
  reached = 0
  w.removeMenu()
  w.once('ready-to-show', () => w.show())
  // Closing the window is a skip: the tour must not come back at each start.
  // A quit is no skip: after "Quit & Reopen" the tour opens again (ADR 0012).
  w.on('close', () => {
    if (!quitting && !getSettings().onboardingDone) void finish(true)
  })
  w.on('closed', () => {
    if (win === w) win = null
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
