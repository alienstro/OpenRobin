/** IPC channel names + payload types shared by main, preloads and renderers. */
import type { Annotation } from './annotations'
import type { ModelInfo } from './models'
import type { Settings } from './settings'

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
  /** main -> overlay: start / stop / cancel microphone recording. */
  mic: 'mic:command',
  /** overlay -> main: the finished recording (or an error). */
  micResult: 'mic:result',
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

  // Settings window (renderer -> main, invoke/handle)
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  keySave: 'key:save',
  keyClear: 'key:clear',
  keyTest: 'key:test',
  modelsList: 'models:list',
  voicesList: 'voices:list',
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
  source: 'portal' | 'globalShortcut'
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
  cmd: 'start' | 'stop' | 'cancel'
}

export type MicResult =
  { ok: true; wav: Uint8Array; durationMs: number; peak: number } | { ok: false; error: string }

export interface OverlayConfig {
  followCursor: boolean
  showCaptions: boolean
  hotkeyLabel: string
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
  onMic(cb: (c: MicCommand) => void): void
  sendMicResult(r: MicResult): void
  onClip(cb: (c: ClipMessage) => void): void
  onStopAudio(cb: () => void): void
  sendClipEvent(e: ClipEvent): void
  onConfig(cb: (c: OverlayConfig) => void): void
}

// ---- Question panel ----

export interface PanelInit {
  /** 'ask' shows a text box. 'pills' shows clickable follow-up questions. */
  mode: 'ask' | 'pills'
  suggestions: string[]
}

export interface PanelApi {
  onInit(cb: (i: PanelInit) => void): void
  ask(text: string): void
  close(): void
}

// ---- Settings window ----

export type KeySource = 'keychain' | 'env' | 'none'

export interface SettingsSnapshot {
  settings: Settings
  defaults: Settings
  key: { source: KeySource; backend: string; canStore: boolean }
  hotkey: { label: string; status: string }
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

export interface SettingsApi {
  get(): Promise<SettingsSnapshot>
  save(s: Settings): Promise<Settings>
  /** Stores the key (main process only keeps it). Resolves to an error message or null. */
  saveKey(key: string): Promise<string | null>
  clearKey(): Promise<void>
  /** Tests the typed key, or the stored one when `key` is empty. */
  testKey(key: string): Promise<KeyTestResult>
  listModels(): Promise<ModelLists>
  listVoices(ttsModel: string): Promise<string[]>
  openExternal(url: string): void
  close(): void
}
