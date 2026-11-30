/** IPC channel names + payload types shared by main, preloads and renderers. */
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
  /** main -> overlay: fly to a spot, hold, fly back. */
  point: 'buddy:point',
  /** main -> overlay: start / stop / cancel microphone recording. */
  mic: 'mic:command',
  /** overlay -> main: the finished recording (or an error). */
  micResult: 'mic:result',
  /** main -> overlay: play this mp3. */
  play: 'audio:play',
  /** main -> overlay: stop playback now. */
  stopAudio: 'audio:stop',
  /** overlay -> main: playback finished (or failed). */
  playEnded: 'audio:ended',
  /** main -> overlay: user preferences + hotkey label. */
  overlayConfig: 'overlay:config',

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
  /** overlay-local CSS px */
  x: number
  y: number
  label: string | null
  holdMs: number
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
  onMic(cb: (c: MicCommand) => void): void
  sendMicResult(r: MicResult): void
  onPlay(cb: (mp3: Uint8Array) => void): void
  onStopAudio(cb: () => void): void
  sendPlayEnded(error?: string): void
  onConfig(cb: (c: OverlayConfig) => void): void
}

// ---- Settings window ----

export type KeySource = 'keychain' | 'env' | 'none'

export interface SettingsSnapshot {
  settings: Settings
  defaults: Settings
  key: { source: KeySource; backend: string; canStore: boolean }
  hotkey: { label: string; status: string }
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
