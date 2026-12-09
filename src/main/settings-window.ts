import { BrowserWindow, app, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { AppError, toAppError, userMessage } from '../shared/errors'
import { DEFAULT_SETTINGS } from '../shared/settings'
import {
  IPC,
  type KeyTestResult,
  type McpServerDraft,
  type RoutineDraft,
  type MemoryView,
  type SettingsSnapshot
} from '../shared/ipc'
import { browserStatus, installBrowserHost, startPairing, unpairAll } from './browser'
import { listRoutines, morningNow, removeRoutine, runNow, saveRoutine } from './routines/ipc'
import { listServers, removeServer, saveServer, setTrust, signIn, testServer } from './mcp/ipc'
import { clearApiKey, getApiKey, keyStatus, saveApiKey } from './keystore'
import { applyTypedTrigger, typedStatus } from './key-trigger'
import { client, getMemory } from './loop'
import { listModels, listVoices } from './models'
import { getSettings, saveSettings } from './settings-store'
import { sendConfig } from './overlay'
import {
  checkForUpdateNow,
  getUpdateState,
  onUpdateState,
  openReleasePage,
  restartToUpdate,
  updateSettingsChanged
} from './updater'
import { log } from './log'
import { t } from '../shared/i18n'

let win: BrowserWindow | null = null
let onOpenOnboarding: () => void = () => undefined

/** The tour is its own module; the settings window only asks for it. */
export function setOnboardingOpener(fn: () => void): void {
  onOpenOnboarding = fn
}
/** The default push-to-talk keys. A Mac holds Control+Option (see shared/chord.ts). */
const DEFAULT_LABEL = process.platform === 'darwin' ? 'Ctrl+Option' : 'Ctrl+Alt+Space'
/** `status` is a function, so the text follows a change of language. */
let hotkeyInfo: { label: string; status: (() => string) | null; toggle: boolean } = {
  label: DEFAULT_LABEL,
  status: null,
  toggle: false
}

/**
 * `label` names the keys when they differ from the default (the Mac fallback shortcut).
 * `toggle`: a press starts and the next press sends, in place of hold (ADR 0010).
 */
export function setHotkeyInfo(status: () => string, label = DEFAULT_LABEL, toggle = false): void {
  hotkeyInfo = { label, status, toggle }
}

export const getHotkeyLabel = (): string => hotkeyInfo.label

export const getHotkeyToggle = (): boolean => hotkeyInfo.toggle

export const getHotkeyStatus = (): string => hotkeyInfo.status?.() || t('hotkey.starting')

export function pushOverlayConfig(): void {
  const s = getSettings()
  sendConfig({
    followCursor: s.followCursor,
    showCaptions: s.showCaptions,
    hotkeyLabel: hotkeyInfo.label,
    hotkeyToggle: hotkeyInfo.toggle,
    hud: process.env['OPENROBIN_HUD'] === '1'
  })
}

/** The first-run tour may also save and test the key. */
let extraTrusted: () => BrowserWindow | null = () => null
export function trustWindow(getter: () => BrowserWindow | null): void {
  extraTrusted = getter
}

/** Only the settings window and the tour may call the settings/key APIs. */
const trusted = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean =>
  (!!win && e.sender === win.webContents) ||
  (() => {
    const w = extraTrusted()
    return !!w && !w.isDestroyed() && e.sender === w.webContents
  })()

const URL_ALLOWED = /^https:\/\/openrouter\.ai\//

function handle<A, R>(channel: string, fn: (arg: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (e, arg: A) => {
    if (!trusted(e)) throw new Error('forbidden')
    return fn(arg)
  })
}

export function registerSettingsIpc(): void {
  handle(IPC.settingsGet, (): SettingsSnapshot => {
    const k = keyStatus()
    return {
      settings: getSettings(),
      defaults: DEFAULT_SETTINGS,
      key: { source: k.source, backend: k.backend, canStore: k.canStore },
      hotkey: { ...hotkeyInfo, status: getHotkeyStatus() },
      typedStatus: typedStatus()
    }
  })
  handle(IPC.settingsSave, async (s: unknown) => {
    const saved = await saveSettings(s)
    pushOverlayConfig()
    await applyTypedTrigger()
    updateSettingsChanged()
    return saved
  })
  handle(IPC.keySave, async (key: unknown): Promise<string | null> => {
    try {
      await saveApiKey(String(key))
      return null
    } catch (e) {
      return (e as Error).message
    }
  })
  handle(IPC.keyClear, () => clearApiKey())
  handle(IPC.keyTest, async (typed: unknown): Promise<KeyTestResult> => {
    const candidate = typeof typed === 'string' && typed.trim() ? typed.trim() : undefined
    if (!candidate && !getApiKey()) {
      return { ok: false, message: userMessage(new AppError('no-key', '', 'key')) }
    }
    try {
      const info = await client.keyInfo(candidate)
      const left =
        info.limitRemaining !== null
          ? t('key.creditLeft', { amount: info.limitRemaining.toFixed(2) })
          : info.usage !== null
            ? t('key.spent', { amount: info.usage.toFixed(2) })
            : ''
      return { ok: true, message: t('key.works', { left }) }
    } catch (e) {
      const err = toAppError(e, 'key')
      log('settings', 'key test failed', err.kind, err.status ?? '')
      return { ok: false, message: userMessage(err) }
    }
  })
  handle(IPC.memoryGet, async (): Promise<MemoryView> => {
    const snap = await getMemory().snapshot()
    return { ...snap, dir: join(app.getPath('userData'), 'memory') }
  })
  handle(IPC.memorySaveProfile, (t: unknown) =>
    getMemory().setProfileText(String(t).slice(0, 8000))
  )
  handle(IPC.memoryDelete, (id: unknown) => getMemory().deleteEntry(String(id)))
  handle(IPC.memoryClear, () => getMemory().clear())
  handle(IPC.browserGet, () => browserStatus())
  handle(IPC.browserPair, () => startPairing())
  handle(IPC.browserUnpair, () => unpairAll())
  handle(IPC.browserInstall, async () => {
    try {
      return { browsers: (await installBrowserHost()).browsers }
    } catch (e) {
      return { browsers: [], error: (e as Error).message }
    }
  })
  handle(IPC.routinesList, () => listRoutines())
  handle(IPC.routinesSave, (d: RoutineDraft) => saveRoutine(d))
  handle(IPC.routinesRemove, (id: unknown) => removeRoutine(String(id)))
  handle(IPC.routinesRun, (id: unknown) => runNow(id))
  handle(IPC.morningNow, () => morningNow())
  handle(IPC.mcpList, () => listServers())
  handle(IPC.mcpSave, (d: McpServerDraft) => saveServer(d))
  handle(IPC.mcpRemove, (id: unknown) => removeServer(String(id)))
  handle(IPC.mcpTest, (id: unknown) => testServer(id))
  handle(IPC.mcpSignIn, (id: unknown) => signIn(id))
  handle(IPC.mcpTrust, (d: { id: unknown; trust: unknown }) => setTrust(d?.id, d?.trust))
  handle(IPC.modelsList, () => listModels())
  handle(IPC.voicesList, (m: unknown) => listVoices(String(m)))
  ipcMain.on(IPC.openExternal, (e, url: unknown) => {
    if (!trusted(e)) return
    if (typeof url === 'string' && URL_ALLOWED.test(url)) void shell.openExternal(url)
  })
  handle(IPC.updateGet, () => getUpdateState())
  handle(IPC.updateCheck, () => checkForUpdateNow())
  ipcMain.on(IPC.updateRestart, (e) => trusted(e) && restartToUpdate())
  ipcMain.on(IPC.updateOpenRelease, (e) => trusted(e) && openReleasePage())
  onUpdateState((s) => {
    if (win && !win.isDestroyed()) win.webContents.send(IPC.updateState, s)
  })
  ipcMain.on(IPC.openOnboarding, (e) => trusted(e) && onOpenOnboarding())
  ipcMain.on(IPC.closeSettings, (e) => trusted(e) && win?.close())
}

export function openSettings(): BrowserWindow {
  if (win && !win.isDestroyed()) {
    win.show()
    win.focus()
    return win
  }
  win = new BrowserWindow({
    // The side menu takes 240px of the width (issue 29).
    width: 880,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    title: t('window.settings'),
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.removeMenu()
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/settings.html`)
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/settings.html'))
  }
  return win
}

export const getSettingsWindow = (): BrowserWindow | null => win

/** "Don't show these" on the follow-up pills (issue 51). An open Settings window shows it. */
export async function hideSuggestions(): Promise<void> {
  try {
    const saved = await saveSettings({ ...getSettings(), showSuggestions: false })
    if (win && !win.isDestroyed()) win.webContents.send(IPC.settingsChanged, saved)
  } catch (e) {
    log('settings', 'hide suggestions failed', (e as Error).message)
  }
}
export const appName = (): string => app.getName()
