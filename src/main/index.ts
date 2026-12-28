import { BrowserWindow, app, ipcMain, screen } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  createOverlays,
  getOverlay,
  isOverlayWindow,
  overlayBounds,
  sendBubble,
  sendBuddyMove,
  sendLocale,
  sendPtt,
  sendStatus
} from './overlay'
import {
  askText,
  wakeFrame,
  resetWake,
  initLoop,
  onWalkAction,
  openTyped,
  panelDismissed,
  pttDown,
  pttUp,
  setJobControl,
  stopAll
} from './loop'
import {
  initAgent,
  isJobRunning,
  isAsking,
  onAgentCard,
  openJobsWindow,
  refreshJobs,
  shutdownAgent,
  startJob,
  stopJob
} from './agent'
import { makeQuitHandler } from './quit'
import { directCommand } from '../shared/agent-direct'
import { parseTaskCommand } from '../shared/agent-command'
import { initPanel, getPanelWindow, reloadPanelForLanguage } from './panel'
import { applyTypedTrigger } from './key-trigger'
import { getSettings, loadSettings, onLanguageChange } from './settings-store'
import { initKeystore, keyStatus } from './keystore'
import { loadServers } from './mcp/store'
import { initBrowser, shutdownBrowser } from './browser'
import { loadRoutines } from './routines/store'
import { startScheduler } from './routines/scheduler'
import { isOnboardingOpen, notifyPtt, openOnboarding, registerOnboardingIpc } from './onboarding'
import {
  getSettingsWindow,
  allowAlways,
  hideSuggestions,
  openSettings,
  pushOverlayConfig,
  wakeEnabled,
  registerSettingsIpc,
  setHotkeyInfo,
  setKeyControl,
  areKeysPaused,
  setOnboardingOpener
} from './settings-window'
import { createTray, refreshTrayMenu, setTrayStatus } from './tray'
import { initUpdater } from './updater'
import { fixedCorner, setPointerSource, startKwinCursor, toBuddyMove } from './cursor'
import {
  startGlobalShortcutHotkey,
  startPortalHotkey,
  stopGlobalShortcutHotkey,
  type PttHandlers,
  type PttSource
} from './hotkey'
import { startMacHotkey, stopMacHotkey } from './mac-hotkey'
import { chordLabel, resolvePtt, toAccelerator } from '../shared/chord'
import { ensureMicAccess, hasAccessibility, onAccessibilityGranted } from './mac-permissions'
import { log } from './log'
import { getLocale, t } from '../shared/i18n'
import { IPC } from '../shared/ipc'
import { runSelfShot } from './selfshot'
import type { BuddyMove } from '../shared/ipc'

// productName is 'OpenRobin' but the data dir stays lowercase (stable path, matches phase 1).
// OPENROBIN_DATA_DIR is a dev switch: it keeps test runs apart from the real settings and memory.
app.setPath(
  'userData',
  (!app.isPackaged && process.env['OPENROBIN_DATA_DIR']) ||
    join(app.getPath('appData'), 'openrobin')
)

// Chromium keeps its cookie key in the OS keychain; these switches stop that (ADR 0008).
if (process.platform === 'darwin') app.commandLine.appendSwitch('use-mock-keychain')
if (process.platform === 'linux') app.commandLine.appendSwitch('password-store', 'basic')

if (!app.requestSingleInstanceLock()) app.quit()

const status: Record<string, string> = {}
const setStatus = (k: string, v: string): void => {
  status[k] = v
  sendStatus(status)
}

// A menu-bar app: no Dock icon (LSUIElement in the packaged Info.plist does the same).
if (process.platform === 'darwin') app.dock?.hide()

const isWayland = process.env['XDG_SESSION_TYPE'] === 'wayland'
/** Debug switch used to document what works without the KWin helper script. */
const noKwin = process.env['OPENROBIN_NO_KWIN'] === '1'

/** A typed text is a question, or a job when it starts with "/do". A pill is not typed. */
async function askOrJob(text: string, typed = true): Promise<boolean> {
  const task = parseTaskCommand(text)
  if (task === null) return askText(text, typed)
  const error = await startJob(task, undefined, typed ? directCommand(task) : undefined)
  if (error) sendBubble({ text: error, kind: 'error', ttlMs: 9000 })
  return !error
}

function onPtt(down: boolean, source: PttSource): void {
  log('ptt', down ? 'DOWN' : 'UP', source)
  sendPtt({ down, source })
  setStatus('ptt', `${down ? 'DOWN' : 'up'} (${source})`)
  // While the tour is open, the key only shows that it works. It does not start a question.
  if (isOnboardingOpen()) return notifyPtt(down)
  if (down) pttDown()
  else void pttUp()
}

const isMac = process.platform === 'darwin'
const pttHandlers: PttHandlers = {
  onDown: (s: PttSource) => onPtt(true, s),
  onUp: (s: PttSource) => onPtt(false, s),
  onAsk: () => openTyped()
}

/**
 * Bind push-to-talk to the stored keys on macOS and X11 (ADR 0019). The old keys go first.
 * Returns false when the OS refuses the keys.
 */
async function bindPtt(stored: readonly string[] = getSettings().pttKeys): Promise<boolean> {
  stopMacHotkey()
  stopGlobalShortcutHotkey()
  if (isMac) {
    const keys = resolvePtt(stored, true)
    if (await startMacHotkey(pttHandlers, keys)) {
      const label = chordLabel(keys, true)
      setStatus('hotkey', 'macOS key hook (key down and key up)')
      setHotkeyInfo(() => t('hotkey.mac', { keys: label }), label, false, 'keyhook')
      return true
    }
  }
  const keys = resolvePtt(stored, false)
  const ok = startGlobalShortcutHotkey(pttHandlers, isMac, toAccelerator(keys))
  setStatus('hotkey', ok ? 'globalShortcut (down only, emulated up)' : 'NO HOTKEY')
  setHotkeyInfo(
    () => (ok ? t(isMac ? 'hotkey.globalMac' : 'hotkey.global') : t('hotkey.none')),
    chordLabel(keys, isMac),
    ok && isMac,
    ok ? 'globalShortcut' : 'none'
  )
  return ok
}

async function setupHotkey(): Promise<void> {
  if (isWayland) {
    try {
      await startPortalHotkey(pttHandlers)
      setStatus('hotkey', 'portal GlobalShortcuts bound')
      setHotkeyInfo(() => t('hotkey.portal'), undefined, false, 'portal')
      return
    } catch (e) {
      log('hotkey', 'portal failed:', (e as Error).message)
      setStatus('hotkey', `portal FAILED: ${(e as Error).message}`)
      const error = (e as Error).message
      setHotkeyInfo(() => t('hotkey.portalFailed', { error }))
    }
  }
  await bindPtt()
  if (isMac && !hasAccessibility()) {
    // No Accessibility permission yet: keep the emulated shortcut, and switch when it is allowed.
    onAccessibilityGranted(() => {
      // An open key recorder binds the keys when it closes, with the hook then.
      if (areKeysPaused()) return
      void bindPtt().then(pushOverlayConfig)
      void applyTypedTrigger().then((r) => setStatus('typed', r.status))
    })
  }
}

/**
 * Dev/test only. SIGUSR2 = key down, SIGHUP = key up (drive the loop without a keyboard).
 * SIGWINCH = open the question box. With OPENROBIN_ASK_FILE=<file>, SIGUSR1 is not used:
 * SIGTERM-safe `SIGCONT` reads the file and asks its text, as if it was typed.
 */
function setupDebugSignals(): void {
  if (process.env['OPENROBIN_DEBUG_SIGNALS'] !== '1') return
  process.on('SIGUSR2', () => onPtt(true, 'globalShortcut'))
  process.on('SIGHUP', () => onPtt(false, 'globalShortcut'))
  process.on('SIGWINCH', () => openTyped())
  process.on('SIGCONT', () => {
    const file = process.env['OPENROBIN_ASK_FILE']
    if (file) void readFile(file, 'utf8').then((t) => askOrJob(t))
  })
}

async function setupCursor(): Promise<void> {
  const place = (p: { x: number; y: number }, source: BuddyMove['source']): void => {
    const m = toBuddyMove(p, source)
    if (m) sendBuddyMove(m)
  }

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
      setPointerSource('kwin')
      setStatus('cursor', 'kwin script')
      app.on('before-quit', () => void k.stop())
    } else {
      setPointerSource('fixed-corner')
      setStatus('cursor', 'fixed corner (no kwin script)')
      place(fixedCorner(), 'fixed-corner')
    }
    return
  }
  // X11 / macOS: Electron can read the pointer directly. Poll it.
  setPointerSource('electron')
  setStatus('cursor', 'electron screen.getCursorScreenPoint')
  setInterval(() => place(screen.getCursorScreenPoint(), 'electron'), 16)
}

app.on('second-instance', () => openSettings())
ipcMain.on(IPC.localeGet, (e) => {
  e.returnValue = getLocale().code
})

app.whenReady().then(async () => {
  await loadSettings()
  // The windows read the new locale again. The tray menu is built again, too.
  onLanguageChange(() => {
    const panel = getPanelWindow()
    for (const w of BrowserWindow.getAllWindows()) {
      // The overlays hold live state and the microphone. The panel may hold an approval prompt.
      // Both draw again with no loss (see ADR 0004). The other windows reload.
      if (isOverlayWindow(w) || w === panel) continue
      w.webContents.reload()
    }
    sendLocale(getLocale().code)
    pushOverlayConfig()
    reloadPanelForLanguage()
    refreshTrayMenu()
  })
  await initKeystore()
  await loadServers()
  await loadRoutines()
  // A failure of the browser link must not stop the start of the app (review S3).
  await initBrowser().catch((e: Error) => log('browser', 'init failed:', e.message))
  app.on('before-quit', shutdownBrowser)
  registerSettingsIpc()
  registerOnboardingIpc()
  setOnboardingOpener(openOnboarding)
  setKeyControl({
    bindPtt,
    pausePtt: () => {
      stopMacHotkey()
      stopGlobalShortcutHotkey()
    }
  })
  initLoop({ openSettings, setStatus, onActivity: setTrayStatus })
  initAgent({ onActivity: setTrayStatus, stopAnswers: stopAll })
  app.on(
    'before-quit',
    makeQuitHandler(shutdownAgent, () => app.exit(0))
  )
  setJobControl({
    stop: stopJob,
    start: (task, direct) => startJob(task, undefined, direct),
    isAsking,
    answer: onAgentCard
  })
  ipcMain.on(IPC.wakeFrame, (event, frame: unknown) => {
    if (event.sender !== getOverlay()?.webContents) return
    if (!wakeEnabled() || frame === null) return resetWake()
    if (frame instanceof Float32Array && frame.length === 1024) wakeFrame(frame, isJobRunning())
  })
  initPanel({
    onAsk: (text, typed) => void askOrJob(text, typed),
    onWalk: onWalkAction,
    onDismiss: panelDismissed,
    onAgent: onAgentCard,
    onHideSuggestions: () => void hideSuggestions(),
    // A failed save leaves the prompt open: the user must not think that the mode is on.
    onAlwaysAllow: () => void allowAlways().then((saved) => saved && onAgentCard('job')),
    onFollowUp: openTyped
  })
  createTray()
  log('app', 'ready', {
    ozone: app.commandLine.getSwitchValue('ozone-platform') || '(default)',
    session: process.env['XDG_SESSION_TYPE'],
    bounds: overlayBounds()
  })
  let started = false
  const win = createOverlays(() => {
    // Runs when the primary overlay has loaded, and again after a display change.
    resetWake()
    pushOverlayConfig()
    if (started) return
    started = true
    const shot = process.env['OPENROBIN_SELFSHOT']
    if (shot) {
      void runSelfShot(shot)
      return
    }
    void setupCursor().then(refreshJobs)
    if (getSettings().onboardingDone) void ensureMicAccess()
    setupDebugSignals()
    void setupHotkey().then(pushOverlayConfig)
    void applyTypedTrigger().then((r) => setStatus('typed', r.status))
    // First run: the tour. Later runs without a key: settings, so the user can paste one.
    if (!getSettings().onboardingDone || process.env['OPENROBIN_OPEN_ONBOARDING'] === '1') {
      openOnboarding()
    } else if (keyStatus().source === 'none' || process.env['OPENROBIN_OPEN_SETTINGS'] === '1') {
      openSettings()
    }
    if (process.env['OPENROBIN_OPEN_JOBS'] === '1') openJobsWindow()
    startScheduler()
    initUpdater({
      onChange: refreshTrayMenu,
      getDialogParent: getSettingsWindow,
      beforeRestart: async () => {
        await shutdownAgent()
        app.releaseSingleInstanceLock()
      }
    })
  })
  setStatus('session', `${process.env['XDG_SESSION_TYPE']} / ${process.env['XDG_CURRENT_DESKTOP']}`)
  void win
})

// The overlay stays open for the app's lifetime; closing settings must not quit.
app.on('window-all-closed', () => undefined)
