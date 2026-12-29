/** IPC channel names + payload types shared by main, preloads and renderers. */
import type { JobRecord } from './agent-job'
import type { Annotation, Shape } from './annotations'
import type { McpAuth, McpServerConfig } from './mcp'
import type { ModelInfo } from './models'
import type { Routine } from './routines'
import type { Settings } from './settings'
import type { UpdateState } from './update'

export const IPC = {
  /** main -> overlay: move the buddy (screen/overlay-local CSS px). */
  buddyMove: 'buddy:move',
  /** main -> overlay: push-to-talk state changed. */
  pttState: 'ptt:state',
  /** main -> overlay: status line for the debug HUD. */
  status: 'status',
  /** main -> overlay: what the buddy is doing (idle / listening / thinking / speaking). */
  buddyState: 'buddy:state',
  /** main -> overlay: show a caption bubble. */
  bubble: 'buddy:bubble',
  /** main -> overlay: the robin flies to a spot, waits and flies back. */
  point: 'buddy:point',
  /** main -> overlay: draw rings, boxes, arrows and lines, or clear them (null). */
  annotate: 'overlay:annotate',
  /** main -> overlay: a pinned shape moved with its target. */
  annotateMove: 'overlay:annotate-move',
  /** main -> overlay: fade out and remove these shapes (their target is gone). */
  annotateDrop: 'overlay:annotate-drop',
  /** main -> overlay: start / stop / cancel microphone recording. */
  mic: 'mic:command',
  /** overlay -> main: the finished recording (or an error). */
  micResult: 'mic:result',
  wakeFrame: 'mic:wake-frame',
  /** main -> overlay: queue this clip after the clips that are already queued. */
  playClip: 'audio:clip',
  /** main -> overlay: stop playback now and drop the queue. */
  stopAudio: 'audio:stop',
  /** overlay -> main: a clip started or ended. */
  clipEvent: 'audio:clip-event',
  /** main -> overlay: user preferences + hotkey label. */
  overlayConfig: 'overlay:config',

  // Question panel: the text box and the suggestion pills (own window)
  /** main -> panel: what to show. */
  panelInit: 'panel:init',
  /** panel -> main: the user typed a question or clicked a pill. */
  panelAsk: 'panel:ask',
  /** panel -> main: close the panel (Escape, or a click outside). */
  panelClose: 'panel:close',
  /** panel -> main: a button of the walkthrough card. */
  panelWalk: 'panel:walk',
  /** panel -> main: a button of the agent card (Stop, or an answer to the approval prompt). */
  panelAgent: 'panel:agent',
  /** panel -> main: "Don't show these" on the follow-up pills (issue 51). */
  panelHideSuggestions: 'panel:hide-suggestions',
  /** result card -> main: open the question box. */
  panelFollowUp: 'panel:follow-up',
  /** main -> overlay: show or hide the "OpenRobin is in control" frame. */
  control: 'overlay:control',

  // Jobs window (agent jobs): the live steps, Stop and the history
  jobsGet: 'jobs:get',
  jobsStart: 'jobs:start',
  jobsStop: 'jobs:stop',
  jobsClear: 'jobs:clear',
  /** jobs window -> main: the answer to the permission request (issue 31). */
  jobsAnswer: 'jobs:answer',
  /** main -> jobs window: the state changed. */
  jobsUpdate: 'jobs:update',

  // Settings window (renderer -> main, invoke/handle)
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  /** main -> settings window: the app saved the settings (the pills turned them off). */
  settingsChanged: 'settings:changed',
  /** settings window -> main: let the shortcut keys go while the key recorder is open. */
  keysPause: 'keys:pause',
  macPermissions: 'mac:permissions',
  macRequest: 'mac:request',
  keySave: 'key:save',
  keyClear: 'key:clear',
  keyTest: 'key:test',
  modelsList: 'models:list',
  voicesList: 'voices:list',
  memoryGet: 'memory:get',
  memorySaveProfile: 'memory:save-profile',
  memoryDelete: 'memory:delete',
  memoryClear: 'memory:clear',
  browserGet: 'browser:get',
  browserPair: 'browser:pair',
  browserUnpair: 'browser:unpair',
  browserInstall: 'browser:install',
  routinesList: 'routines:list',
  routinesSave: 'routines:save',
  routinesRemove: 'routines:remove',
  routinesRun: 'routines:run',
  morningNow: 'routines:morning-now',
  mcpList: 'mcp:list',
  mcpSave: 'mcp:save',
  mcpRemove: 'mcp:remove',
  mcpTest: 'mcp:test',
  mcpSignIn: 'mcp:sign-in',
  mcpTrust: 'mcp:trust',
  /** A window asks for its locale code, one time, when its preload starts (sendSync). */
  localeGet: 'locale:get',
  /** The language changed. The overlays and the panel draw their texts again, with no reload. */
  localeChanged: 'locale:changed',
  updateGet: 'update:get',
  updateCheck: 'update:check',
  updateRestart: 'update:restart',
  updateOpenRelease: 'update:open-release',
  /** main -> settings window: the update state changed. */
  updateState: 'update:state',
  openOnboarding: 'onboarding:open',
  onboardGet: 'onboard:get',
  onboardMic: 'onboard:mic',
  onboardCapture: 'onboard:capture',
  onboardShortcuts: 'onboard:shortcuts',
  onboardConfigure: 'onboard:configure',
  onboardTyped: 'onboard:typed',
  onboardMorning: 'onboard:morning',
  onboardDemo: 'onboard:demo',
  onboardPerms: 'onboard:perms',
  onboardPane: 'onboard:pane',
  onboardDragApp: 'onboard:drag-app',
  onboardAccessPrompt: 'onboard:access-prompt',
  /** onboarding -> main: the number of the step on the screen. */
  onboardStep: 'onboard:step',
  onboardFinish: 'onboard:finish',
  /** main -> onboarding: the push-to-talk key went down or up. */
  onboardPtt: 'onboard:ptt',
  openExternal: 'shell:open-external',
  closeSettings: 'settings:close'
} as const

export interface BuddyMove {
  /** Display that holds the pointer. The other overlays hide the robin. */
  displayId: number
  x: number
  y: number
  /** where the position came from, shown in the HUD */
  source: 'kwin' | 'fixed-corner' | 'electron'
}

export interface PttState {
  down: boolean
  source: 'portal' | 'globalShortcut' | 'keyhook'
}

export type BuddyState = 'idle' | 'listening' | 'thinking' | 'speaking'

export interface BubbleMessage {
  text: string
  kind: 'answer' | 'error' | 'info'
  /** Keep it up until `null` text arrives (used while speaking); otherwise hide after ttlMs. */
  sticky?: boolean
  ttlMs?: number
}

export interface PointMessage {
  displayId: number
  /** overlay-local CSS px */
  x: number
  y: number
  /** How long the robin stays at the spot. */
  holdMs: number
}

/** An annotation with an id, so the overlay can remove it. */
export type AnnotationItem = Annotation & { id: number }

export interface AnnotationMove {
  id: number
  shape: Shape
}

export interface ClipMessage {
  /** The answer that owns the clip. The overlay sends it back in its events. */
  run: number
  id: number
  /** mp3 bytes, or null when the voice failed: the overlay then waits `silentMs`. */
  mp3: Uint8Array | null
  silentMs: number
}

export interface ClipEvent {
  run: number
  id: number
  type: 'started' | 'ended'
  /** Set on 'ended' when the clip could not play. */
  error?: string
}

export interface MicCommand {
  cmd: 'start' | 'stop' | 'cancel' | 'chime' | 'wake-off'
}

export type MicResult =
  { ok: true; wav: Uint8Array; durationMs: number; peak: number } | { ok: false; error: string }

export interface OverlayConfig {
  wakeWord?: boolean
  followCursor: boolean
  showCaptions: boolean
  showShortcutHint: boolean
  hotkeyLabel: string
  /** A press starts and the next press sends, in place of hold (ADR 0010). */
  hotkeyToggle: boolean
  /** show the debug HUD (OPENROBIN_HUD=1) */
  hud: boolean
}

export interface OverlayApi {
  onBuddyMove(cb: (m: BuddyMove) => void): void
  onPttState(cb: (s: PttState) => void): void
  onStatus(cb: (lines: Record<string, string>) => void): void
  onBuddyState(cb: (s: BuddyState) => void): void
  onBubble(cb: (b: BubbleMessage | null) => void): void
  onPoint(cb: (p: PointMessage | null) => void): void
  onAnnotate(cb: (items: AnnotationItem[] | null) => void): void
  onAnnotateMove(cb: (moves: AnnotationMove[]) => void): void
  onAnnotateDrop(cb: (ids: number[]) => void): void
  onMic(cb: (c: MicCommand) => void): void
  sendWakeFrame(samples: Float32Array | null): void
  sendMicResult(r: MicResult): void
  onClip(cb: (c: ClipMessage) => void): void
  onStopAudio(cb: () => void): void
  sendClipEvent(e: ClipEvent): void
  onConfig(cb: (c: OverlayConfig) => void): void
  onControl(cb: (c: ControlState) => void): void
  onLocale(cb: (code: string) => void): void
}

/** The "OpenRobin is in control" frame of the overlay. */
export interface ControlState {
  /** Approved native pointer target in logical pixels relative to the display. */
  target?: { displayId: number; x: number; y: number }
  on: boolean
  /** How the user takes back control, for example "Press Esc or Stop to stop." */
  hint: string
}

// ---- Question panel ----

/** The card of a walkthrough: the step on the screen and its buttons. */
export interface WalkCard {
  title: string
  /** 1-based number of the step. */
  step: number
  total: number
  caption: string
  /** True while the app waits for the model: the Next button is off. */
  busy: boolean
}

export type WalkAction = 'next' | 'stop'

/** The card of an agent job: what it does now, and the approval prompt when one waits. */
export interface AgentCard {
  task: string
  step: number
  maxSteps: number
  /** What the agent does now ("Looking at the screen…"). */
  line: string
  /** The action that waits for the user. Without it, the card only shows the state. */
  approve?: { action: string }
  /** How to take back control. */
  hint: string
}

/** A button of the agent card. */
export type AgentCardAction = 'stop' | 'once' | 'job' | 'deny'
/** Only a click in the prompt can turn on Always allow: no voice, and no jobs window (ADR 0030). */
export type PanelAgentAction = AgentCardAction | 'always'

export interface PanelInit {
  /** 'ask' shows a text box. 'pills' shows follow-up questions. 'walk' shows the step card.
   * 'result' shows the answer of a finished job (ADR 0029). */
  mode: 'ask' | 'pills' | 'walk' | 'agent' | 'result'
  suggestions: string[]
  /** Pills that follow an answer: they offer "Don't show these". The morning ideas do not. */
  followUp?: boolean
  walk?: WalkCard
  agent?: AgentCard
  result?: string
}

export interface PanelApi {
  onInit(cb: (i: PanelInit) => void): void
  ask(text: string): void
  close(): void
  /** Turn the follow-up pills off (showSuggestions: false) and close them. */
  hideSuggestions(): void
  /** Close the result card and open the question box. */
  followUp(): void
  walk(action: WalkAction): void
  agent(action: PanelAgentAction): void
}

// ---- Jobs window ----

export interface JobsSnapshot {
  /** The job that runs now, or null. */
  current: JobRecord | null
  /** Past jobs, newest first. Text only. */
  history: JobRecord[]
  /** The model has a key and the input backend can start. */
  ready: boolean
  /** The reason why a job cannot start now, or ''. */
  blocked: string
  /** The name of the input backend, for the footer. */
  backend: string
  /** How to take back control while a job runs, or ''. */
  hint: string
  /**
   * The action that waits for the user, as in the panel, or null. With `keys` (type, key) only the
   * panel takes the answer: a click in the jobs window takes the focus from the target app.
   */
  approve: (NonNullable<AgentCard['approve']> & { keys: boolean }) | null
}

/** An answer to the permission request. Stop has its own button. */
export type JobsAnswer = Exclude<AgentCardAction, 'stop'>

export interface JobsApi {
  get(): Promise<JobsSnapshot>
  /** Resolves to an error text, or null when the job started. */
  start(task: string): Promise<string | null>
  stop(): void
  clearHistory(): Promise<void>
  answer(action: JobsAnswer): void
  onUpdate(cb: (s: JobsSnapshot) => void): void
}

// ---- Settings window ----

export type KeySource = 'stored' | 'env' | 'none'
export type HotkeyPath = 'portal' | 'keyhook' | 'globalShortcut' | 'none'

export interface SettingsSnapshot {
  settings: Settings
  defaults: Settings
  key: { source: KeySource; backend: string; canStore: boolean }
  /**
   * `path`: how push-to-talk listens. Only 'keyhook' takes a modifier-only chord (ADR 0019).
   * `custom`: the user may record keys (macOS and X11, not Wayland).
   */
  hotkey: {
    label: string
    status: string
    toggle: boolean
    path: HotkeyPath
    mac: boolean
    custom: boolean
  }
  /** State of the double-tap key listener. */
  typedStatus: string
}

export interface KeyTestResult {
  ok: boolean
  message: string
}

export interface ModelLists {
  chat: ModelInfo[]
  stt: ModelInfo[]
  tts: ModelInfo[]
}

/** What the memory holds, for the settings window. */
export interface MemoryView {
  /** The text of PROFILE.md. */
  profile: string
  history: { id: string; at: string; summary: string }[]
  /** The folder of the files, so the user can find them. */
  dir: string
}

/** A saved MCP server for the settings window. `hasSecret`: a token or sign-in is stored. */
export type McpServerView = McpServerConfig & { hasSecret: boolean }

/** The form of the settings window for one new server. Only the main process holds the token. */
export interface McpServerDraft {
  name: string
  /** A command line (stdio) or an URL (http). */
  target: string
  auth: McpAuth
  token: string
}

export interface McpApi {
  list(): Promise<McpServerView[]>
  /** Resolves to an error text, or null. */
  save(d: McpServerDraft): Promise<string | null>
  remove(id: string): Promise<void>
  /** Connect once, for the user. This starts a stdio command. */
  test(id: string): Promise<KeyTestResult>
  /** Open the browser sign-in of an OAuth server. */
  signIn(id: string): Promise<KeyTestResult>
  /** Trust the read-only marks of one server, so its read-only tools run with no prompt. */
  setTrust(id: string, trust: boolean): Promise<void>
}

/** The form of the settings window for one new routine. */
export interface RoutineDraft {
  name: string
  prompt: string
  kind: 'daily' | 'startup'
  /** "HH:MM", for a daily routine. */
  time: string
}

export interface RoutinesApi {
  list(): Promise<Routine[]>
  /** Resolves to an error text, or null. */
  save(d: RoutineDraft): Promise<string | null>
  remove(id: string): Promise<void>
  /** Start the routine now, as a user action. Resolves to an error text, or null. */
  run(id: string): Promise<string | null>
  /** Show the morning suggestions now. Resolves to the number of suggestions. */
  morningNow(): Promise<number>
}

export interface BrowserView {
  paired: { browser: string; at: number }[]
  /** Paired browsers that are connected now. */
  connected: number
}

export interface BrowserApi {
  get(): Promise<BrowserView>
  /** Show a 6-digit code for 2 minutes. Type it in the popup of the extension. */
  pair(): Promise<{ code: string; expires: number }>
  unpair(): Promise<void>
  /** Write the host program and the manifests. Resolves to the names of the browsers, or an error. */
  install(): Promise<{ browsers: string[]; error?: string }>
}

export interface UpdateApi {
  get(): Promise<UpdateState>
  /** "Check now": works when the switch is off, too. */
  check(): Promise<UpdateState>
  /** Linux: restart into the new version. The user pressed the button. */
  restart(): void
  openRelease(): void
  onState(cb: (s: UpdateState) => void): void
}

export interface SettingsApi {
  update: UpdateApi
  browser: BrowserApi
  routines: RoutinesApi
  mcp: McpApi
  get(): Promise<SettingsSnapshot>
  /** `error` is set when the keys are invalid or the OS refused them. The old keys then stay. */
  save(s: Settings): Promise<{ settings: Settings; error: string | null }>
  /** Let the shortcut keys go while the key recorder is open, and bind them again after. */
  pauseKeys(paused: boolean): Promise<void>
  /** The app saved the settings without this window. */
  onChanged(cb: (s: Settings) => void): void
  /** macOS: the state of the privacy permissions. It never shows a prompt. */
  macPermissions(): Promise<MacPermissions>
  /** macOS: ask for the microphone the first time. Each other case opens System Settings. */
  requestMacPermission(pane: MacPane): Promise<void>
  /** Stores the key (main process only keeps it). Resolves to an error message or null. */
  saveKey(key: string): Promise<string | null>
  clearKey(): Promise<void>
  /** Tests the typed key, or the stored one when `key` is empty. */
  testKey(key: string): Promise<KeyTestResult>
  listModels(): Promise<ModelLists>
  listVoices(ttsModel: string): Promise<string[]>
  getMemory(): Promise<MemoryView>
  /** Saves the edited PROFILE.md. Resolves to the cleaned text. */
  saveProfile(text: string): Promise<string>
  deleteMemoryEntry(id: string): Promise<void>
  clearMemory(): Promise<void>
  openOnboarding(): void
  openExternal(url: string): void
  close(): void
}

// ---- First-run tour ----

export interface OnboardingSnapshot {
  key: { source: KeySource; backend: string; canStore: boolean }
  platform: string
  /** Wayland session: the shortcuts come from the portal. */
  wayland: boolean
  /** A packaged Mac app: this run has an .app file that the user can drag. */
  appDrag: boolean
  hotkeyLabel: string
  hotkeyToggle: boolean
  hotkeyStatus: string
  typedTrigger: Settings['typedTrigger']
  typedStatus: string
  morningEnabled: boolean
}

export interface PortalShortcutInfo {
  id: string
  description: string
  /** The keys that the user bound, or ''. */
  trigger: string
}

/** A macOS privacy page of System Settings. */
export type MacPane = 'screen' | 'accessibility' | 'microphone' | 'inputMonitoring'

/** The macOS privacy state. Off macOS every value says granted. */
export interface MacPermissions {
  /** 'granted', 'denied', 'restricted' or 'not-determined' (Electron media access status). */
  screen: string
  accessibility: boolean
  microphone: string
}

export type MicAccess = 'granted' | 'denied' | 'not-determined' | 'unknown'

export interface OnboardingApi {
  get(): Promise<OnboardingSnapshot>
  saveKey(key: string): Promise<string | null>
  testKey(key: string): Promise<KeyTestResult>
  /** macOS asks the user. Other systems answer 'granted' and the page tests the real mic. */
  micAccess(): Promise<MicAccess>
  /** macOS: the state of the three privacy permissions. */
  macPermissions(): Promise<MacPermissions>
  /** macOS: open a page of System Settings. */
  openMacPane(pane: MacPane): Promise<void>
  /** macOS: start a file drag of the OpenRobin app. Resolves to false if it cannot start. */
  startAppDrag(): Promise<boolean>
  /** macOS: show the system Accessibility dialog. Resolves to true when already allowed. */
  promptAccessibility(): Promise<boolean>
  /** Takes one screenshot and reports its size. The image is dropped at once. */
  testCapture(): Promise<KeyTestResult>
  shortcuts(): Promise<PortalShortcutInfo[]>
  /** Opens the desktop shortcut editor (portal version 2). Resolves to false if it cannot. */
  configureShortcuts(): Promise<boolean>
  setTypedTrigger(t: Settings['typedTrigger']): Promise<string>
  /** Turns the morning suggestions on or off. Resolves to the saved value. */
  setMorning(on: boolean): Promise<boolean>
  onPtt(cb: (down: boolean) => void): void
  /** Hides the tour, asks a short question about the screen, and shows the tour again. */
  runDemo(): Promise<boolean>
  /** Tell the main process which step shows. */
  setStep(n: number): void
  finish(skipped: boolean): void
  openExternal(url: string): void
}
