import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type OverlayApi, type PanelApi, type SettingsApi } from '../shared/ipc'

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
  onAnnotate: on(IPC.annotate),
  onAnnotateMove: on(IPC.annotateMove),
  onAnnotateDrop: on(IPC.annotateDrop),
  onMic: on(IPC.mic),
  sendMicResult: (r) => ipcRenderer.send(IPC.micResult, r),
  onClip: on(IPC.playClip),
  onStopAudio: (cb) => {
    ipcRenderer.on(IPC.stopAudio, () => cb())
  },
  sendClipEvent: (e) => ipcRenderer.send(IPC.clipEvent, e),
  onConfig: on(IPC.overlayConfig)
}

// One preload for both windows (sandboxed preloads can't load shared chunks). Each page only
// gets its own API; the main process also checks which window a settings request came from.
const page = (globalThis as unknown as { location: { pathname: string } }).location.pathname
if (page.endsWith('panel.html')) {
  const panelApi: PanelApi = {
    onInit: on(IPC.panelInit),
    ask: (text) => ipcRenderer.send(IPC.panelAsk, text),
    close: () => ipcRenderer.send(IPC.panelClose),
    walk: (action) => ipcRenderer.send(IPC.panelWalk, action)
  }
  contextBridge.exposeInMainWorld('openrobinPanel', panelApi)
} else if (page.endsWith('settings.html')) {
  const settingsApi: SettingsApi = {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s),
    saveKey: (key) => ipcRenderer.invoke(IPC.keySave, key),
    clearKey: () => ipcRenderer.invoke(IPC.keyClear),
    testKey: (key) => ipcRenderer.invoke(IPC.keyTest, key),
    listModels: () => ipcRenderer.invoke(IPC.modelsList),
    listVoices: (m) => ipcRenderer.invoke(IPC.voicesList, m),
    getMemory: () => ipcRenderer.invoke(IPC.memoryGet),
    saveProfile: (t) => ipcRenderer.invoke(IPC.memorySaveProfile, t),
    deleteMemoryEntry: (id) => ipcRenderer.invoke(IPC.memoryDelete, id),
    clearMemory: () => ipcRenderer.invoke(IPC.memoryClear),
    openOnboarding: () => ipcRenderer.send(IPC.openOnboarding),
    openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
    close: () => ipcRenderer.send(IPC.closeSettings)
  }
  contextBridge.exposeInMainWorld('openrobinSettings', settingsApi)
} else {
  contextBridge.exposeInMainWorld('openrobin', api)
}
