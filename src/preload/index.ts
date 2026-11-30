import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type OverlayApi } from '../shared/ipc'

const api: OverlayApi = {
  onBuddyMove: (cb) => ipcRenderer.on(IPC.buddyMove, (_e, m) => cb(m)),
  onPttState: (cb) => ipcRenderer.on(IPC.pttState, (_e, s) => cb(s)),
  onStatus: (cb) => ipcRenderer.on(IPC.status, (_e, l) => cb(l))
}

contextBridge.exposeInMainWorld('openrobin', api)
