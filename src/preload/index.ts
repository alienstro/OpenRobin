import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type OverlayApi, type SettingsApi } from '../shared/ipc'

const on =
  <T>(channel: string) =>
  (cb: (v: T) => void): void => {
    ipcRenderer.on(channel, (_e, v: T) => cb(v))
  }

const api: OverlayApi = {
  onBuddyMove: on(IPC.buddyMove),
  onPttState: on(IPC.pttState),
  onStatus: on(IPC.status),
  onBuddyState: on(IPC.buddyState),
  onBubble: on(IPC.bubble),
  onPoint: on(IPC.point),
  onMic: on(IPC.mic),
  sendMicResult: (r) => ipcRenderer.send(IPC.micResult, r),
  onPlay: on(IPC.play),
  onStopAudio: (cb) => {
    ipcRenderer.on(IPC.stopAudio, () => cb())
  },
  sendPlayEnded: (error) => ipcRenderer.send(IPC.playEnded, error),
  onConfig: on(IPC.overlayConfig)
}

// One preload for both windows (sandboxed preloads can't load shared chunks). Each page only
// gets its own API; the main process also checks which window a settings request came from.
const page = (globalThis as unknown as { location: { pathname: string } }).location.pathname
if (page.endsWith('settings.html')) {
  const settingsApi: SettingsApi = {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s),
    saveKey: (key) => ipcRenderer.invoke(IPC.keySave, key),
    clearKey: () => ipcRenderer.invoke(IPC.keyClear),
    testKey: (key) => ipcRenderer.invoke(IPC.keyTest, key),
    listModels: () => ipcRenderer.invoke(IPC.modelsList),
    listVoices: (m) => ipcRenderer.invoke(IPC.voicesList, m),
    openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
    close: () => ipcRenderer.send(IPC.closeSettings)
  }
  contextBridge.exposeInMainWorld('openrobinSettings', settingsApi)
} else {
  contextBridge.exposeInMainWorld('openrobin', api)
}
