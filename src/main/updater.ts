import { BrowserWindow, app, dialog, shell } from 'electron'
import electronUpdater from 'electron-updater'
import {
  CHECK_EVERY_MS,
  isNewer,
  isReleaseUrl,
  parseLatestRelease,
  updateKind,
  type UpdateKind,
  type UpdateState
} from '../shared/update'
import { getSettings } from './settings-store'
import { log } from './log'

/** What a version check finds. `download` is set when the backend already loads the files. */
export interface UpdateFound {
  version: string
  url: string
  download?: Promise<unknown>
}

/** One way to find (and maybe get) a new version. */
export interface UpdateBackend {
  check(): Promise<UpdateFound | null>
  /** Linux only: replace the app and restart. */
  install?(): void | Promise<void>
}

export interface UpdateServiceDeps {
  kind: UpdateKind
  backend: UpdateBackend
  currentVersion: string
  isEnabled(): boolean
  /** Called when the state changes. */
  onState(state: UpdateState): void
  /** Called one time for each version that the app has not told the user about. */
  onNewVersion(state: UpdateState & { phase: 'available' | 'ready' }): void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (t: unknown) => void
}

export interface UpdateService {
  state(): UpdateState
  /** The user pressed "Check now". It also works when the switch is off. */
  checkNow(): Promise<UpdateState>
  start(): void
  /** The settings changed: check now when checks are on and no check ran yet. */
  settingsChanged(): void
  stop(): void
  restart(): void
}

export function createUpdateService(d: UpdateServiceDeps): UpdateService {
  const setTimer = d.setTimer ?? ((fn, ms) => setInterval(fn, ms))
  const clearTimer = d.clearTimer ?? ((t) => clearInterval(t as NodeJS.Timeout))
  let state: UpdateState = { kind: d.kind, phase: 'idle' }
  let timer: unknown = null
  let running: Promise<UpdateState> | null = null
  let restarting = false
  const told = new Set<string>()

  const set = (next: UpdateState): UpdateState => {
    state = next
    d.onState(state)
    return state
  }
  const tell = (s: UpdateState & { phase: 'available' | 'ready' }): void => {
    const key = `${s.phase}:${s.version}`
    if (told.has(key)) return
    told.add(key)
    d.onNewVersion(s)
  }

  async function run(): Promise<UpdateState> {
    if (d.kind === 'none') return state
    // A finished download stays: a later check, or a failed one, must not remove "Restart to update".
    if (state.phase === 'ready') return state
    set({ kind: d.kind, phase: 'checking' })
    try {
      const found = await d.backend.check()
      if (!found || !isNewer(found.version, d.currentVersion)) {
        return set({ kind: d.kind, phase: 'current' })
      }
      const { version, url } = found
      if (d.kind === 'notify' || !found.download) {
        const s = set({ kind: d.kind, phase: 'available', version, url })
        tell(s as UpdateState & { phase: 'available' })
        return s
      }
      set({ kind: d.kind, phase: 'downloading', version, url })
      await found.download
      const s = set({ kind: d.kind, phase: 'ready', version, url })
      tell(s as UpdateState & { phase: 'ready' })
      return s
    } catch (e) {
      log('update', 'check failed:', (e as Error).message)
      return set({ kind: d.kind, phase: 'error', message: (e as Error).message })
    }
  }
  /** One check at a time: a second call gets the same answer. */
  const guarded = (): Promise<UpdateState> => {
    running ??= run().finally(() => (running = null))
    return running
  }

  return {
    state: () => state,
    checkNow: guarded,
    start() {
      if (d.kind === 'none' || timer) return
      const tick = (): void => {
        if (d.isEnabled()) void guarded()
      }
      tick()
      timer = setTimer(tick, CHECK_EVERY_MS)
    },
    settingsChanged() {
      if (d.kind !== 'none' && d.isEnabled() && state.phase === 'idle') void guarded()
    },
    stop() {
      if (timer) clearTimer(timer)
      timer = null
    },
    restart() {
      if (state.phase !== 'ready' || restarting) return
      restarting = true
      // The install may stop the agent first. A failure lets the user try again.
      Promise.resolve(d.backend.install?.()).catch((e: unknown) => {
        restarting = false
        log('update', 'restart failed:', (e as Error).message)
      })
    }
  }
}

// ---- Electron wiring ----

/** Linux AppImage: electron-updater loads the file. It never installs on its own. */
function appImageBackend(beforeRestart: () => Promise<void>): UpdateBackend {
  const { autoUpdater } = electronUpdater
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  return {
    async check() {
      const r = await autoUpdater.checkForUpdates()
      if (!r || !r.isUpdateAvailable) return null
      const version = r.updateInfo.version
      return {
        version,
        url: `https://github.com/alienstro/OpenRobin/releases/tag/v${version}`,
        download: r.downloadPromise ?? undefined
      }
    },
    install: async () => {
      // quitAndInstall starts the new AppImage at once. The new process needs the single-instance lock,
      // so the old process stops its work and gives the lock back first (ADR 0003).
      await beforeRestart()
      autoUpdater.quitAndInstall()
    }
  }
}

/** macOS: read the newest release from GitHub and show a link. Squirrel.Mac cannot update an unsigned app. */
function releaseListBackend(): UpdateBackend {
  return {
    async check() {
      const res = await fetch('https://api.github.com/repos/alienstro/OpenRobin/releases/latest', {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenRobin' },
        signal: AbortSignal.timeout(15_000)
      })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
      return parseLatestRelease(await res.json())
    }
  }
}

let service: UpdateService | null = null
const listeners = new Set<(s: UpdateState) => void>()
const sendAll = (s: UpdateState): void => {
  for (const l of listeners) l(s)
}

export function onUpdateState(fn: (s: UpdateState) => void): void {
  listeners.add(fn)
}

export const getUpdateState = (): UpdateState => service?.state() ?? { kind: 'none', phase: 'idle' }
export const checkForUpdateNow = (): Promise<UpdateState> =>
  service?.checkNow() ?? Promise.resolve(getUpdateState())
export const updateSettingsChanged = (): void => service?.settingsChanged()
export const restartToUpdate = (): void => service?.restart()
export function openReleasePage(): void {
  const s = getUpdateState()
  const url = 'url' in s ? s.url : ''
  if (isReleaseUrl(url)) void shell.openExternal(url)
}

/** The tray adds an item for a new version. */
export function updateMenuItems(): Electron.MenuItemConstructorOptions[] {
  const s = getUpdateState()
  if (s.phase === 'ready') {
    return [{ label: `Restart to update to ${s.version}`, click: () => restartToUpdate() }]
  }
  if (s.phase === 'available') {
    return [{ label: `A new version is out: ${s.version}…`, click: () => openReleasePage() }]
  }
  if (s.phase === 'downloading') return [{ label: `Loading ${s.version}…`, enabled: false }]
  return []
}

async function askUser(
  s: UpdateState & { phase: 'available' | 'ready' },
  getParent: () => BrowserWindow | null
): Promise<void> {
  // The overlays are click-through and take no focus: never use one as the parent of the dialog.
  const win = getParent()
  const parent = win && !win.isDestroyed() ? win : undefined
  const ready = s.phase === 'ready'
  const opts: Electron.MessageBoxOptions = {
    type: 'info',
    title: 'OpenRobin',
    message: ready ? `OpenRobin ${s.version} is ready.` : `A new version is out: ${s.version}.`,
    detail: ready
      ? 'Restart now to use it? If you choose Later, the app keeps the old version until you restart it from the tray.'
      : 'This app has no Apple signature, so it cannot update itself. Open the release page to get the new version.',
    buttons: ready ? ['Restart now', 'Later'] : ['Open release page', 'Later'],
    defaultId: 0,
    cancelId: 1
  }
  const { response } = parent
    ? await dialog.showMessageBox(parent, opts)
    : await dialog.showMessageBox(opts)
  if (response !== 0) return
  if (ready) restartToUpdate()
  else openReleasePage()
}

/** Start the update checks. Does nothing in a dev run or in a package-manager install. */
export function initUpdater(opts: {
  onChange: () => void
  /** The window that can own the update dialog (Settings), or null for no parent. */
  getDialogParent: () => BrowserWindow | null
  /** Runs before the restart: stop the work and release the single-instance lock. */
  beforeRestart: () => Promise<void>
}): void {
  const kind = updateKind({
    platform: process.platform,
    packaged: app.isPackaged,
    appImage: !!process.env['APPIMAGE']
  })
  const backend =
    kind === 'download'
      ? appImageBackend(opts.beforeRestart)
      : kind === 'notify'
        ? releaseListBackend()
        : { check: async () => null }
  service = createUpdateService({
    kind,
    backend,
    currentVersion: app.getVersion(),
    isEnabled: () => getSettings().updateChecks,
    onState: (s) => {
      sendAll(s)
      opts.onChange()
    },
    onNewVersion: (s) => void askUser(s, opts.getDialogParent)
  })
  service.start()
}
