/** IPC channel names + payload types shared by main, preload and renderer. */
export const IPC = {
  /** main -> overlay: move the buddy (screen/overlay-local CSS px). */
  buddyMove: 'buddy:move',
  /** main -> overlay: push-to-talk state changed. */
  pttState: 'ptt:state',
  /** main -> overlay: status line for the debug HUD. */
  status: 'status'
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

export interface OverlayApi {
  onBuddyMove(cb: (m: BuddyMove) => void): void
  onPttState(cb: (s: PttState) => void): void
  onStatus(cb: (lines: Record<string, string>) => void): void
}
