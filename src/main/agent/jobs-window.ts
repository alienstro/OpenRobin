/** The jobs window: the live steps of the job, a Stop button and the history. */
import { BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { IPC, type JobsAnswer, type JobsSnapshot } from '../../shared/ipc'
import { t } from '../../shared/i18n'

let win: BrowserWindow | null = null

export interface JobsHandlers {
  snapshot(): JobsSnapshot
  start(task: string): Promise<string | null>
  stop(): void
  clearHistory(): void
  answer(action: JobsAnswer): void
}

export function registerJobsIpc(h: JobsHandlers): void {
  const trusted = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean =>
    !!win && !win.isDestroyed() && e.sender === win.webContents
  ipcMain.handle(IPC.jobsGet, (e) => {
    if (!trusted(e)) throw new Error('forbidden')
    return h.snapshot()
  })
  ipcMain.handle(IPC.jobsStart, (e, task: unknown) => {
    if (!trusted(e)) throw new Error('forbidden')
    return typeof task === 'string' && task.trim()
      ? h.start(task.trim().slice(0, 500))
      : t('agent.writeTask')
  })
  ipcMain.on(IPC.jobsStop, (e) => trusted(e) && h.stop())
  ipcMain.handle(IPC.jobsClear, (e) => {
    if (!trusted(e)) throw new Error('forbidden')
    h.clearHistory()
  })
  ipcMain.on(IPC.jobsAnswer, (e, action: unknown) => {
    if (!trusted(e)) return
    if (action === 'once' || action === 'job' || action === 'deny') h.answer(action)
  })
}

export function openJobsWindow(): void {
  if (win && !win.isDestroyed()) {
    win.show()
    win.focus()
    return
  }
  win = new BrowserWindow({
    // Wide enough for the two columns of the Marker look (issue 31).
    width: 960,
    height: 780,
    minWidth: 480,
    minHeight: 480,
    title: t('window.jobs'),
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
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/jobs.html`)
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/jobs.html'))
  }
}

/** Send the new state to the window, when it is open. */
export function pushJobs(s: JobsSnapshot): void {
  if (win && !win.isDestroyed()) win.webContents.send(IPC.jobsUpdate, s)
}

/** Hide the window when it holds the focus, so that it cannot catch the typing of the agent. */
export function hideJobsWindow(): void {
  if (win && !win.isDestroyed() && win.isFocused()) win.hide()
}

/** The window, for the screenshot tool. */
export const getJobsWindow = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)
