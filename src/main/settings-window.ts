import { BrowserWindow, app, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { AppError, toAppError, userMessage } from '../shared/errors'
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../shared/settings'
import { CHORD_MESSAGES, chordLabel, resolvePtt } from '../shared/chord'
import {
  IPC,
  type KeyTestResult,
  type McpServerDraft,
  type RoutineDraft,
  type MemoryView,
  type HotkeyPath,
  type SettingsSnapshot
} from '../shared/ipc'
import { browserStatus, installBrowserHost, startPairing, unpairAll } from './browser'
import { listRoutines, morningNow, removeRoutine, runNow, saveRoutine } from './routines/ipc'
import { listServers, removeServer, saveServer, setTrust, signIn, testServer } from './mcp/ipc'
import { knownPane, permissions, requestMacPermission } from './mac-permissions'
import { clearApiKey, getApiKey, keyStatus, saveApiKey } from './keystore'
import { applyTypedTrigger, stopTypedTrigger, typedStatus } from './key-trigger'
import { keysProblem, rebindKeys } from './rebind'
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
const isMac = process.platform === 'darwin'
/** The default push-to-talk keys. A Mac holds Control+Option (see shared/chord.ts). */
const DEFAULT_LABEL = chordLabel(resolvePtt([], isMac), isMac)
/** `status` is a function, so the text follows a change of language. */
let hotkeyInfo: {
  label: string
  status: (() => string) | null
  toggle: boolean
  path: HotkeyPath
} = { label: DEFAULT_LABEL, status: null, toggle: false, path: 'none' }

/**
 * `label` names the keys in use. `toggle`: a press starts and the next press sends, in place of
 * hold (ADR 0010). `path`: how push-to-talk listens (ADR 0019).
 */
export function setHotkeyInfo(
  status: () => string,
  label = DEFAULT_LABEL,
  toggle = false,
  path: HotkeyPath = 'none'
): void {
  hotkeyInfo = { label, status, toggle, path }
}

/** index.ts owns the push-to-talk handlers; the settings window only asks it to bind keys. */
let keyControl: { bindPtt(keys: readonly string[]): Promise<boolean>; pausePtt(): void } = {
  bindPtt: async () => true,
  pausePtt: () => undefined
}
export function setKeyControl(c: typeof keyControl): void {
  keyControl = c
}

/** The portal owns the Wayland keys: Save and the recorder never touch them. */
const bindPtt = (keys: readonly string[]): Promise<boolean> =>
  hotkeyInfo.path === 'portal' ? Promise.resolve(true) : keyControl.bindPtt(keys)

let keysPaused = false
/** True while the key recorder is open. Nothing may bind the keys then. */
export const areKeysPaused = (): boolean => keysPaused
/** Let the keys go while the recorder is open: a bound key never reaches the window. */
async function pauseKeys(paused: boolean): Promise<void> {
  if (paused === keysPaused) return
  keysPaused = paused
  if (paused) {
    if (hotkeyInfo.path !== 'portal') keyControl.pausePtt()
    stopTypedTrigger()
    return
  }
  await bindPtt(getSettings().pttKeys)
  await applyTypedTrigger()
  pushOverlayConfig()
}

export const getHotkeyLabel = (): string => hotkeyInfo.label

export const getHotkeyToggle = (): boolean => hotkeyInfo.toggle

export const getHotkeyStatus = (): string => hotkeyInfo.status?.() || t('hotkey.starting')

export const wakeEnabled = (): boolean =>
  !win &&
  !extraTrusted() &&
  getSettings().onboardingDone &&
  getSettings().wakeWord &&
  !!getApiKey() &&
  !process.env['OPENROBIN_SELFSHOT'] &&
  !process.env['OPENROBIN_FAKE_MIC']

export function pushOverlayConfig(): void {
  const s = getSettings()
  sendConfig({
    wakeWord: wakeEnabled(),
    followCursor: s.followCursor,
    showCaptions: s.showCaptions,
    showShortcutHint: s.showShortcutHint,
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
      hotkey: {
        ...hotkeyInfo,
        status: getHotkeyStatus(),
        mac: isMac,
        custom: process.env['XDG_SESSION_TYPE'] !== 'wayland'
      },
      typedStatus: typedStatus()
    }
  })
  handle(IPC.settingsSave, async (s: unknown) => {
    await pauseKeys(false)
    const prev = getSettings()
    const next = normalizeSettings(s)
    // Check again here: the window is trusted, but main owns the keys (ADR 0019).
    const problem = keysProblem(prev, next, hotkeyInfo.path === 'keyhook')
    const bound =
      !problem &&
      (await rebindKeys(prev, next, {
        bindPtt,
        bindAsk: applyTypedTrigger,
        releaseAsk: stopTypedTrigger
      }))
    const error = problem ? t(CHORD_MESSAGES[problem]) : bound ? null : t('keys.refused')
    // On an error the old keys stay bound and stored. The other settings are saved.
    const keep = { pttKeys: prev.pttKeys, askKeys: prev.askKeys, typedTrigger: prev.typedTrigger }
    const saved = await saveSettings(error ? { ...next, ...keep } : next)
    pushOverlayConfig()
    updateSettingsChanged()
    return { settings: saved, error }
  })
  handle(IPC.keysPause, (paused: unknown) => pauseKeys(paused === true))
  handle(IPC.macPermissions, () => permissions())
  handle(IPC.macRequest, (pane: unknown) => requestMacPermission(knownPane(pane)))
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
    // Each page fits this content size in its default state, in English.
    width: 720,
    height: 624,
    minWidth: 720,
    minHeight: 480,
    useContentSize: true,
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
  pushOverlayConfig()
  win.on('closed', () => {
    win = null
    pushOverlayConfig()
    // A window closed with the recorder open must not leave the keys unbound.
    void pauseKeys(false)
  })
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

/** Save a choice from a card. An open Settings window shows it. Resolves to false on an error. */
async function saveFromCard(change: Partial<Settings>): Promise<boolean> {
  try {
    const saved = await saveSettings({ ...getSettings(), ...change })
    if (win && !win.isDestroyed()) win.webContents.send(IPC.settingsChanged, saved)
    return true
  } catch (e) {
    log('settings', 'save from a card failed', (e as Error).message)
    return false
  }
}

/** "Don't show these" on the follow-up pills (issue 51). */
export const hideSuggestions = (): Promise<boolean> => saveFromCard({ showSuggestions: false })

/** Always allow on the approval prompt (ADR 0030). */
export const allowAlways = (): Promise<boolean> => saveFromCard({ agentPermissionMode: 'always' })
export const appName = (): string => app.getName()
