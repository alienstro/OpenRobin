import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC,
  type OnboardingApi,
  type OverlayApi,
  type PanelApi,
  type JobsApi,
  type SettingsApi
} from '../shared/ipc'
import type { UpdateState } from '../shared/update'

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
  sendWakeFrame: (samples) => ipcRenderer.send(IPC.wakeFrame, samples),
  sendMicResult: (r) => ipcRenderer.send(IPC.micResult, r),
  onClip: on(IPC.playClip),
  onStopAudio: (cb) => {
    ipcRenderer.on(IPC.stopAudio, () => cb())
  },
  sendClipEvent: (e) => ipcRenderer.send(IPC.clipEvent, e),
  onConfig: on(IPC.overlayConfig),
  onControl: on(IPC.control),
  onLocale: on(IPC.localeChanged)
}

// One preload for both windows (sandboxed preloads can't load shared chunks). Each page only
// gets its own API; the main process also checks which window a settings request came from.
const page = (globalThis as unknown as { location: { pathname: string } }).location.pathname
// Each window draws its texts in this locale (src/renderer/i18n.ts).
contextBridge.exposeInMainWorld('openrobinLocale', ipcRenderer.sendSync(IPC.localeGet) as string)
if (page.endsWith('panel.html')) {
  const panelApi: PanelApi = {
    onInit: on(IPC.panelInit),
    ask: (text) => ipcRenderer.send(IPC.panelAsk, text),
    close: () => ipcRenderer.send(IPC.panelClose),
    hideSuggestions: () => ipcRenderer.send(IPC.panelHideSuggestions),
    followUp: () => ipcRenderer.send(IPC.panelFollowUp),
    walk: (action) => ipcRenderer.send(IPC.panelWalk, action),
    agent: (action) => ipcRenderer.send(IPC.panelAgent, action)
  }
  contextBridge.exposeInMainWorld('openrobinPanel', panelApi)
} else if (page.endsWith('jobs.html')) {
  const jobsApi: JobsApi = {
    get: () => ipcRenderer.invoke(IPC.jobsGet),
    start: (task) => ipcRenderer.invoke(IPC.jobsStart, task),
    stop: () => ipcRenderer.send(IPC.jobsStop),
    clearHistory: () => ipcRenderer.invoke(IPC.jobsClear),
    answer: (action) => ipcRenderer.send(IPC.jobsAnswer, action),
    onUpdate: on(IPC.jobsUpdate)
  }
  contextBridge.exposeInMainWorld('openrobinJobs', jobsApi)
} else if (page.endsWith('onboarding.html')) {
  const onboardingApi: OnboardingApi = {
    get: () => ipcRenderer.invoke(IPC.onboardGet),
    saveKey: (key) => ipcRenderer.invoke(IPC.keySave, key),
    testKey: (key) => ipcRenderer.invoke(IPC.keyTest, key),
    micAccess: () => ipcRenderer.invoke(IPC.onboardMic),
    macPermissions: () => ipcRenderer.invoke(IPC.onboardPerms),
    openMacPane: (pane) => ipcRenderer.invoke(IPC.onboardPane, pane),
    startAppDrag: () => ipcRenderer.invoke(IPC.onboardDragApp),
    promptAccessibility: () => ipcRenderer.invoke(IPC.onboardAccessPrompt),
    testCapture: () => ipcRenderer.invoke(IPC.onboardCapture),
    shortcuts: () => ipcRenderer.invoke(IPC.onboardShortcuts),
    configureShortcuts: () => ipcRenderer.invoke(IPC.onboardConfigure),
    setTypedTrigger: (t) => ipcRenderer.invoke(IPC.onboardTyped, t),
    setMorning: (on) => ipcRenderer.invoke(IPC.onboardMorning, on),
    onPtt: (cb) => {
      ipcRenderer.on(IPC.onboardPtt, (_e, down: boolean) => cb(down))
    },
    runDemo: () => ipcRenderer.invoke(IPC.onboardDemo),
    setStep: (n) => ipcRenderer.send(IPC.onboardStep, n),
    finish: (skipped) => ipcRenderer.send(IPC.onboardFinish, skipped),
    openExternal: (url) => ipcRenderer.send(IPC.openExternal, url)
  }
  contextBridge.exposeInMainWorld('openrobinOnboarding', onboardingApi)
} else if (page.endsWith('settings.html')) {
  const settingsApi: SettingsApi = {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (s) => ipcRenderer.invoke(IPC.settingsSave, s),
    pauseKeys: (paused) => ipcRenderer.invoke(IPC.keysPause, paused),
    onChanged: on(IPC.settingsChanged),
    macPermissions: () => ipcRenderer.invoke(IPC.macPermissions),
    requestMacPermission: (pane) => ipcRenderer.invoke(IPC.macRequest, pane),
    saveKey: (key) => ipcRenderer.invoke(IPC.keySave, key),
    clearKey: () => ipcRenderer.invoke(IPC.keyClear),
    testKey: (key) => ipcRenderer.invoke(IPC.keyTest, key),
    listModels: () => ipcRenderer.invoke(IPC.modelsList),
    listVoices: (m) => ipcRenderer.invoke(IPC.voicesList, m),
    getMemory: () => ipcRenderer.invoke(IPC.memoryGet),
    saveProfile: (t) => ipcRenderer.invoke(IPC.memorySaveProfile, t),
    deleteMemoryEntry: (id) => ipcRenderer.invoke(IPC.memoryDelete, id),
    clearMemory: () => ipcRenderer.invoke(IPC.memoryClear),
    browser: {
      get: () => ipcRenderer.invoke(IPC.browserGet),
      pair: () => ipcRenderer.invoke(IPC.browserPair),
      unpair: () => ipcRenderer.invoke(IPC.browserUnpair),
      install: () => ipcRenderer.invoke(IPC.browserInstall)
    },
    update: {
      get: () => ipcRenderer.invoke(IPC.updateGet),
      check: () => ipcRenderer.invoke(IPC.updateCheck),
      restart: () => ipcRenderer.send(IPC.updateRestart),
      openRelease: () => ipcRenderer.send(IPC.updateOpenRelease),
      onState: (cb) => {
        ipcRenderer.on(IPC.updateState, (_e, s: UpdateState) => cb(s))
      }
    },
    routines: {
      list: () => ipcRenderer.invoke(IPC.routinesList),
      save: (d) => ipcRenderer.invoke(IPC.routinesSave, d),
      remove: (id) => ipcRenderer.invoke(IPC.routinesRemove, id),
      run: (id) => ipcRenderer.invoke(IPC.routinesRun, id),
      morningNow: () => ipcRenderer.invoke(IPC.morningNow)
    },
    mcp: {
      list: () => ipcRenderer.invoke(IPC.mcpList),
      save: (d) => ipcRenderer.invoke(IPC.mcpSave, d),
      remove: (id) => ipcRenderer.invoke(IPC.mcpRemove, id),
      test: (id) => ipcRenderer.invoke(IPC.mcpTest, id),
      signIn: (id) => ipcRenderer.invoke(IPC.mcpSignIn, id),
      setTrust: (id, trust) => ipcRenderer.invoke(IPC.mcpTrust, { id, trust })
    },
    openOnboarding: () => ipcRenderer.send(IPC.openOnboarding),
    openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
    close: () => ipcRenderer.send(IPC.closeSettings)
  }
  contextBridge.exposeInMainWorld('openrobinSettings', settingsApi)
} else {
  contextBridge.exposeInMainWorld('openrobin', api)
}
